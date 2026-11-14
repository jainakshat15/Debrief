import 'server-only';
import { z } from 'zod';
import { DEFAULT_AI_TIERS } from '@/lib/ai';
import { getEnv } from '@/lib/env';
import { errorForLog, logger } from '@/lib/logger';

/**
 * The OpenRouter model catalogue (`GET /models`) for the AI models screen: id, name, context length and per-token
 * prices. Cached in memory for an hour; on failure the last good list is served (marked stale), and with no list at
 * all a built-in list of the default tier models is returned, so the screen always works. Only fetched when the AI
 * provider is OpenRouter (tests and the fake provider never touch the network).
 */

export interface ModelInfo {
  id: string;
  name: string;
  contextLength: number | null;
  /** USD per prompt token. */
  promptPrice: number | null;
  /** USD per completion token. */
  completionPrice: number | null;
  supportsTools: boolean;
  supportsStructuredOutput: boolean;
}

export interface ModelCatalog {
  models: ModelInfo[];
  source: 'openrouter' | 'cache' | 'builtin';
  fetchedAt: Date | null;
  /** Set when the live list couldn't be loaded. */
  error: string | null;
}

const TTL_MS = 60 * 60 * 1000;
const FAILURE_BACKOFF_MS = 2 * 60 * 1000;
const TIMEOUT_MS = 8000;

const priceSchema = z
  .union([z.string(), z.number()])
  .nullable()
  .optional()
  .transform((v) => {
    if (v === null || v === undefined) return null;
    const n = typeof v === 'number' ? v : Number(v);
    return Number.isFinite(n) && n >= 0 ? n : null;
  });

const modelSchema = z
  .object({
    id: z.string().min(1).max(200),
    name: z.string().max(300).optional(),
    context_length: z.number().int().nonnegative().nullable().optional(),
    pricing: z.object({ prompt: priceSchema, completion: priceSchema }).passthrough().nullable().optional(),
    supported_parameters: z.array(z.string()).nullable().optional(),
  })
  .passthrough();

const listSchema = z.object({ data: z.array(z.unknown()) }).passthrough();

/** Parses the `/models` response; invalid entries are skipped, not fatal. Exported for tests. */
export function parseModelList(json: unknown): ModelInfo[] {
  const list = listSchema.parse(json);
  const out: ModelInfo[] = [];
  for (const raw of list.data) {
    const m = modelSchema.safeParse(raw);
    if (!m.success) continue;
    const params = m.data.supported_parameters ?? [];
    out.push({
      id: m.data.id,
      name: m.data.name ?? m.data.id,
      contextLength: m.data.context_length ?? null,
      promptPrice: m.data.pricing?.prompt ?? null,
      completionPrice: m.data.pricing?.completion ?? null,
      supportsTools: params.includes('tools'),
      supportsStructuredOutput: params.includes('structured_outputs') || params.includes('response_format'),
    });
  }
  return out.sort((a, b) => a.id.localeCompare(b.id));
}

/** Built-in fallback (default tier models with list prices as of 2026-11; may be out of date). */
const BUILTIN: ModelInfo[] = [
  ['anthropic/claude-haiku-5.5', 'Anthropic: Claude Haiku 5.5', 200_000, 1e-6, 5e-6],
  ['anthropic/claude-sonnet-5.5', 'Anthropic: Claude Sonnet 5.5', 1_000_000, 3e-6, 15e-6],
  ['anthropic/claude-opus-5.5', 'Anthropic: Claude Opus 5.5', 1_000_000, 5e-6, 25e-6],
  ['google/gemini-3.8-flash', 'Google: Gemini 3.8 Flash', 1_048_576, 0.3e-6, 2.5e-6],
  ['openai/gpt-5.5-mini', 'OpenAI: GPT-5.5 mini', 400_000, 0.25e-6, 2e-6],
  ['openai/gpt-5.5', 'OpenAI: GPT-5.5', 400_000, 1.25e-6, 10e-6],
].map(([id, name, ctx, p, c]) => ({
  id: id as string,
  name: name as string,
  contextLength: ctx as number,
  promptPrice: p as number,
  completionPrice: c as number,
  supportsTools: true,
  supportsStructuredOutput: true,
}));

function builtinList(): ModelInfo[] {
  const ids = new Set(BUILTIN.map((m) => m.id));
  const extra = DEFAULT_AI_TIERS.flatMap((t) => Object.values(t.models)).filter((id) => !ids.has(id));
  return [
    ...BUILTIN,
    ...[...new Set(extra)].map((id) => ({
      id,
      name: id,
      contextLength: null,
      promptPrice: null,
      completionPrice: null,
      supportsTools: true,
      supportsStructuredOutput: true,
    })),
  ];
}

interface CacheState {
  models: ModelInfo[] | null;
  fetchedAt: number;
  failedAt: number;
  error: string | null;
  inflight: Promise<void> | null;
}

const store = globalThis as unknown as { __debriefModelCache?: CacheState };
function cacheState(): CacheState {
  store.__debriefModelCache ??= { models: null, fetchedAt: 0, failedAt: 0, error: null, inflight: null };
  return store.__debriefModelCache;
}

/** Test hook: clear the cache. */
export function resetModelCache(): void {
  store.__debriefModelCache = undefined;
}

async function refresh(state: CacheState, fetchImpl: typeof fetch, baseUrl: string): Promise<void> {
  try {
    const res = await fetchImpl(`${baseUrl}/models`, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`OpenRouter returned ${res.status}`);
    const models = parseModelList(await res.json());
    if (!models.length) throw new Error('OpenRouter returned no models');
    state.models = models;
    state.fetchedAt = Date.now();
    state.error = null;
  } catch (error) {
    state.failedAt = Date.now();
    state.error = 'Couldn’t load the live model list from OpenRouter.';
    logger.warn({ err: errorForLog(error) }, 'admin: OpenRouter model list fetch failed');
  }
}

export async function getModelCatalog(
  options: {
    force?: boolean;
    /** Fetch the live list even when the AI provider is the fake one (an admin clicked "Load live list"). */
    live?: boolean;
    fetchImpl?: typeof fetch;
    now?: number;
  } = {},
): Promise<ModelCatalog> {
  const env = getEnv();
  const state = cacheState();
  const liveAllowed = env.ai.provider === 'openrouter' || options.live || options.fetchImpl || state.models;
  if (!liveAllowed) {
    return { models: builtinList(), source: 'builtin', fetchedAt: null, error: null };
  }
  const now = options.now ?? Date.now();
  const fresh = state.models && now - state.fetchedAt < TTL_MS;
  const backingOff = !options.force && state.failedAt && now - state.failedAt < FAILURE_BACKOFF_MS;
  if ((!fresh || options.force) && !backingOff) {
    state.inflight ??= refresh(state, options.fetchImpl ?? fetch, env.ai.baseUrl).finally(() => {
      state.inflight = null;
    });
    await state.inflight;
  }
  if (state.models) {
    const stale = state.error !== null;
    return {
      models: state.models,
      source: stale ? 'cache' : 'openrouter',
      fetchedAt: new Date(state.fetchedAt),
      error: stale ? `${state.error} Showing the list from earlier.` : null,
    };
  }
  return {
    models: builtinList(),
    source: 'builtin',
    fetchedAt: null,
    error: `${state.error ?? 'The live model list isn’t available.'} Showing a built-in list instead.`,
  };
}

/** Cost per 1M tokens for a model (prompt + completion averaged 3:1, a typical summary workload). */
export function blendedPerMillion(model: ModelInfo | undefined): number | null {
  if (!model || model.promptPrice === null || model.completionPrice === null) return null;
  return ((model.promptPrice * 3 + model.completionPrice) / 4) * 1_000_000;
}
