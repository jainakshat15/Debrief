import 'server-only';
import { and, desc, eq, gt, sql } from 'drizzle-orm';
import { z } from 'zod';
import { aiUsage } from '@/db/schema';
import { getDb } from '@/lib/db';
import { getEnv } from '@/lib/env';
import { AppError, external, isAppError } from '@/lib/errors';
import type { FeatureKey } from '@/lib/features/keys';
import { errorForLog, logger } from '@/lib/logger';
import { createFakeProvider } from './fake';
import { createOpenRouterProvider } from './openrouter';
import { loadAiTiers, modelFor, resolveTeacherAiTier, type AiTaskKind, type AiTier } from './tiers';
import { assertValidContent } from './content';
import type {
  AiMessage,
  AiPdfEngine,
  AiProvider,
  AiToolCall,
  AiToolSpec,
  AiUserContent,
  FinishReason,
  ProviderRequest,
  ProviderResponse,
  ProviderUsage,
} from './types';

// ---------------------------------------------------------------- caller

/** Who the call is for (metering and model choice). A TeacherContext satisfies this shape. */
export interface AiCaller {
  userId: string | null;
  orgId: string | null;
  /** The teacher the cost is attributed to (defaults to userId). */
  teacherId?: string | null;
  aiTier: AiTier;
}

/** Builds a caller for background work (jobs) from the owning teacher. */
export async function aiCallerForTeacher(
  teacherId: string,
  orgId: string | null,
  orgMaxTier: string | null = null,
) {
  return {
    userId: teacherId,
    orgId,
    teacherId,
    aiTier: await resolveTeacherAiTier(teacherId, orgMaxTier),
  } satisfies AiCaller;
}

/** A caller for platform-level work (no teacher): uses the default tier. */
export async function aiCallerForPlatform(): Promise<AiCaller> {
  const tiers = await loadAiTiers();
  const tier = tiers.find((t) => t.key === 'standard') ?? tiers[0];
  if (!tier) throw new AppError('INTERNAL', { message: 'No AI tiers configured.' });
  return { userId: null, orgId: null, teacherId: null, aiTier: tier };
}

// ---------------------------------------------------------------- options

export interface AiCallOptions {
  /** Feature key for metering (and the fake provider's fixture namespace). */
  feature: FeatureKey | 'platform';
  /** Stable task name, "<feature>.<task>", e.g. "summaries.class_summary". */
  task: string;
  caller: AiCaller;
  /** Which tier model to use (default `generate`). */
  kind?: AiTaskKind;
  system?: string;
  /** A single user prompt (appended after `messages`): text, or parts with images / PDFs (see AiContentPart). */
  prompt?: AiUserContent;
  messages?: AiMessage[];
  /** How PDF parts are read (OpenRouter file-parser engine); default: the model's native PDF input when it has one. */
  pdfEngine?: AiPdfEngine;
  temperature?: number;
  maxTokens?: number;
  signal?: AbortSignal;
  /** Admin/diagnostic override of the tier's model. */
  model?: string;
}

export interface AiTextResult {
  text: string;
  toolCalls: AiToolCall[];
  finishReason: FinishReason;
  usage: ProviderUsage;
  model: string;
}

export interface AiObjectResult<T> {
  object: T;
  usage: ProviderUsage;
  model: string;
  /** True when the first answer was invalid and the repair retry fixed it. */
  repaired: boolean;
}

export interface AiTool<S extends z.ZodType = z.ZodType> {
  name: string;
  description: string;
  parameters: S;
}

// ---------------------------------------------------------------- provider

let providerOverride: AiProvider | null = null;
let cachedProvider: AiProvider | null = null;

function provider(): AiProvider {
  if (providerOverride) return providerOverride;
  if (cachedProvider) return cachedProvider;
  const env = getEnv();
  cachedProvider =
    env.ai.provider === 'openrouter' && env.ai.apiKey
      ? createOpenRouterProvider({
          apiKey: env.ai.apiKey,
          baseUrl: env.ai.baseUrl,
          timeoutMs: env.ai.timeoutMs,
          maxRetries: env.ai.maxRetries,
          appUrl: env.appUrl,
        })
      : createFakeProvider();
  return cachedProvider;
}

/** Test helper: route all AI calls to a given provider (null restores the env-selected one). */
export function setAiProviderForTests(p: AiProvider | null): void {
  providerOverride = p;
  cachedProvider = null;
}

function buildMessages(opts: AiCallOptions): AiMessage[] {
  const messages: AiMessage[] = [];
  if (opts.system) messages.push({ role: 'system', content: opts.system });
  if (opts.messages) messages.push(...opts.messages);
  if (opts.prompt) messages.push({ role: 'user', content: opts.prompt });
  if (messages.length === 0) throw new AppError('INTERNAL', { message: 'AI call without messages.' });
  for (const m of messages) if (m.role === 'user') assertValidContent(m.content);
  return messages;
}

function baseRequest(opts: AiCallOptions): ProviderRequest {
  return {
    task: opts.task,
    model: opts.model ?? modelFor(opts.caller.aiTier, opts.kind ?? 'generate'),
    messages: buildMessages(opts),
    ...(opts.temperature !== undefined ? { temperature: opts.temperature } : {}),
    ...(opts.maxTokens !== undefined ? { maxTokens: opts.maxTokens } : {}),
    ...(opts.pdfEngine ? { pdfEngine: opts.pdfEngine } : {}),
    ...(opts.signal ? { signal: opts.signal } : {}),
  };
}

// ---------------------------------------------------------------- metering

interface MeterInput {
  opts: AiCallOptions;
  model: string;
  usage: ProviderUsage | null;
  latencyMs: number;
  error: unknown;
  generationId: string | null;
}

/**
 * Usage of a stream that stopped before the provider reported it (aborted by the user, a dropped connection, a
 * provider error mid-stream): tokens estimated from what was sent and received (~4 characters a token). The cost is
 * filled in by `meter` from this model's recent cost per token, so the budget isn't undercounted.
 */
function estimateStreamUsage(req: ProviderRequest, received: string): ProviderUsage | null {
  if (!received) return null;
  const promptTokens = Math.ceil(JSON.stringify(req.messages).length / 4);
  const completionTokens = Math.ceil(received.length / 4);
  return { promptTokens, completionTokens, totalTokens: promptTokens + completionTokens, costUsd: null };
}

/** Average cost of a token on `model` from recent successful calls (micro-USD); 0 when unknown. */
async function recentCostPerTokenMicroUsd(model: string): Promise<number> {
  const [row] = await getDb()
    .select({
      cost: sql<number>`coalesce(sum(${aiUsage.costMicroUsd}), 0)::float8`,
      tokens: sql<number>`coalesce(sum(${aiUsage.totalTokens}), 0)::float8`,
    })
    .from(
      getDb()
        .select({ costMicroUsd: aiUsage.costMicroUsd, totalTokens: aiUsage.totalTokens })
        .from(aiUsage)
        .where(and(eq(aiUsage.model, model), eq(aiUsage.status, 'ok'), gt(aiUsage.costMicroUsd, 0)))
        .orderBy(desc(aiUsage.createdAt))
        .limit(100)
        .as('recent'),
    );
  const cost = Number(row?.cost ?? 0);
  const tokens = Number(row?.tokens ?? 0);
  return tokens > 0 ? cost / tokens : 0;
}

async function meter({ opts, model, usage, latencyMs, error, generationId }: MeterInput): Promise<void> {
  try {
    let costMicroUsd = usage?.costUsd ? Math.round(usage.costUsd * 1_000_000) : 0;
    if (usage && usage.costUsd === null && usage.totalTokens > 0) {
      costMicroUsd = Math.round((await recentCostPerTokenMicroUsd(model)) * usage.totalTokens);
    }
    await getDb()
      .insert(aiUsage)
      .values({
        userId: opts.caller.userId,
        orgId: opts.caller.orgId,
        teacherId: opts.caller.teacherId ?? opts.caller.userId,
        feature: opts.feature,
        task: opts.task,
        taskKind: opts.kind ?? 'generate',
        tier: opts.caller.aiTier.key,
        model,
        provider: provider().name,
        promptTokens: usage?.promptTokens ?? 0,
        completionTokens: usage?.completionTokens ?? 0,
        totalTokens: usage?.totalTokens ?? 0,
        costMicroUsd,
        latencyMs: Math.round(latencyMs),
        status: error ? 'error' : 'ok',
        errorCode: error ? (isAppError(error) ? error.code : 'INTERNAL') : null,
        generationId,
      });
  } catch (e) {
    logger.error({ err: errorForLog(e), task: opts.task }, 'ai: failed to record usage');
  }
}

// ---------------------------------------------------------------- pre-call guard

/**
 * Runs before every AI call (generate, generateObject, stream). Installed once at startup by
 * `src/features/platform-hooks.ts` (e.g. the admin's monthly AI budget hard stop). Throwing an AppError
 * (typically LIMIT_REACHED) aborts the call before the provider is contacted.
 */
export type AiPreCallGuard = (opts: AiCallOptions) => Promise<void>;
let preCallGuard: AiPreCallGuard | null = null;

export function setAiPreCallGuard(guard: AiPreCallGuard | null): void {
  preCallGuard = guard;
}

async function runPreCallGuard(opts: AiCallOptions): Promise<void> {
  if (preCallGuard) await preCallGuard(opts);
}

async function chatMetered(opts: AiCallOptions, req: ProviderRequest): Promise<ProviderResponse> {
  await runPreCallGuard(opts);
  const started = performance.now();
  try {
    const res = await provider().chat(req);
    await meter({
      opts,
      model: res.model,
      usage: res.usage,
      latencyMs: performance.now() - started,
      error: null,
      generationId: res.generationId,
    });
    return res;
  } catch (error) {
    await meter({
      opts,
      model: req.model,
      usage: null,
      latencyMs: performance.now() - started,
      error,
      generationId: null,
    });
    if (isAppError(error)) throw error;
    throw external('openrouter', error);
  }
}

// ---------------------------------------------------------------- public API

/**
 * Tool parameters describe what the model must SEND, so the input side of the schema is used (transforms,
 * defaults and pipes don't break it). Dates are described as ISO strings; anything JSON Schema can't express
 * becomes `{}` instead of throwing. Arguments are still validated with the zod schema itself (`parseToolArguments`).
 */
export function toolSpec(tool: AiTool): AiToolSpec {
  const parameters = z.toJSONSchema(tool.parameters, {
    io: 'input',
    unrepresentable: 'any',
    override: (ctx) => {
      const def = (ctx.zodSchema as { _zod?: { def?: { type?: string } } })._zod?.def;
      if (def?.type === 'date') {
        ctx.jsonSchema.type = 'string';
        ctx.jsonSchema.format = 'date-time';
      }
    },
  });
  return { name: tool.name, description: tool.description, parameters };
}

/** Plain text (optionally with tool calling). */
export async function generateText(
  opts: AiCallOptions & { tools?: AiTool[]; toolChoice?: ProviderRequest['toolChoice'] },
): Promise<AiTextResult> {
  const req: ProviderRequest = {
    ...baseRequest(opts),
    ...(opts.tools?.length ? { tools: opts.tools.map(toolSpec), toolChoice: opts.toolChoice ?? 'auto' } : {}),
  };
  const res = await chatMetered(opts, req);
  return {
    text: res.text,
    toolCalls: res.toolCalls,
    finishReason: res.finishReason,
    usage: res.usage,
    model: res.model,
  };
}

/** Extracts the JSON value from a model reply (tolerates code fences and leading prose). */
export function extractJson(text: string): unknown {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text);
  const candidate = (fenced?.[1] ?? text).trim();
  try {
    return JSON.parse(candidate) as unknown;
  } catch {
    const start = candidate.search(/[[{]/);
    const end = Math.max(candidate.lastIndexOf('}'), candidate.lastIndexOf(']'));
    if (start >= 0 && end > start) return JSON.parse(candidate.slice(start, end + 1)) as unknown;
    throw new SyntaxError('No JSON found in model reply');
  }
}

function addUsage(a: ProviderUsage, b: ProviderUsage): ProviderUsage {
  return {
    promptTokens: a.promptTokens + b.promptTokens,
    completionTokens: a.completionTokens + b.completionTokens,
    totalTokens: a.totalTokens + b.totalTokens,
    costUsd: a.costUsd === null && b.costUsd === null ? null : (a.costUsd ?? 0) + (b.costUsd ?? 0),
  };
}

/**
 * Structured output: JSON-schema response format, validated with the zod schema, one repair retry.
 * Prefer `.nullable()` over `.optional()` in schemas (better provider support).
 */
export async function generateObject<S extends z.ZodType>(
  opts: AiCallOptions & { schema: S; schemaName?: string; strict?: boolean },
): Promise<AiObjectResult<z.output<S>>> {
  const jsonSchema = z.toJSONSchema(opts.schema, { target: 'draft-7', io: 'output', unrepresentable: 'any' });
  const req: ProviderRequest = {
    ...baseRequest(opts),
    responseFormat: {
      name: (opts.schemaName ?? opts.task).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64),
      schema: jsonSchema,
      strict: opts.strict ?? false,
    },
  };
  const first = await chatMetered(opts, req);
  const firstTry = validate(opts.schema, first.text);
  if (firstTry.ok) return { object: firstTry.value, usage: first.usage, model: first.model, repaired: false };

  logger.warn(
    { task: opts.task, problem: firstTry.problem.slice(0, 300) },
    'ai: invalid structured output, repairing',
  );
  const repairReq: ProviderRequest = {
    ...req,
    messages: [
      ...req.messages,
      { role: 'assistant', content: first.text },
      {
        role: 'user',
        content: `Your reply did not match the required JSON schema. Problems: ${firstTry.problem.slice(0, 1500)}\nReply again with only the corrected JSON, no prose.`,
      },
    ],
  };
  const second = await chatMetered(opts, repairReq);
  const secondTry = validate(opts.schema, second.text);
  if (secondTry.ok) {
    return {
      object: secondTry.value,
      usage: addUsage(first.usage, second.usage),
      model: second.model,
      repaired: true,
    };
  }
  throw external('openrouter', new Error(secondTry.problem), {
    message: 'The AI returned an answer we could not use. Please try again.',
  });
}

function validate<S extends z.ZodType>(
  schema: S,
  text: string,
): { ok: true; value: z.output<S> } | { ok: false; problem: string } {
  let json: unknown;
  try {
    json = extractJson(text);
  } catch (e) {
    return { ok: false, problem: e instanceof Error ? e.message : 'Invalid JSON' };
  }
  const parsed = schema.safeParse(json);
  if (parsed.success) return { ok: true, value: parsed.data };
  return {
    ok: false,
    problem: parsed.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; '),
  };
}

// ---------------------------------------------------------------- streaming

export type AiStreamEvent =
  | { type: 'text'; delta: string }
  | { type: 'tool_call'; call: AiToolCall }
  | { type: 'done'; finishReason: FinishReason; usage: ProviderUsage; model: string }
  | { type: 'error'; code: string; message: string };

export interface AiStream {
  /** Events in order; ends after `done` or `error`. */
  events: ReadableStream<AiStreamEvent>;
  /** Resolves with the full text and tool calls once the stream ends (rejects on error). */
  final: Promise<AiTextResult>;
}

/** Streaming chat (assistant). Tool call arguments are assembled before `tool_call` events are emitted. */
export function streamText(
  opts: AiCallOptions & { tools?: AiTool[]; toolChoice?: ProviderRequest['toolChoice'] },
): AiStream {
  const req: ProviderRequest = {
    ...baseRequest(opts),
    ...(opts.tools?.length ? { tools: opts.tools.map(toolSpec), toolChoice: opts.toolChoice ?? 'auto' } : {}),
  };
  let resolveFinal!: (r: AiTextResult) => void;
  let rejectFinal!: (e: unknown) => void;
  const final = new Promise<AiTextResult>((res, rej) => {
    resolveFinal = res;
    rejectFinal = rej;
  });
  final.catch(() => undefined); // callers may only consume `events`

  const events = new ReadableStream<AiStreamEvent>({
    async start(controller) {
      const started = performance.now();
      let text = '';
      const calls = new Map<number, { id: string; name: string; arguments: string }>();
      try {
        await runPreCallGuard(opts);
        for await (const chunk of provider().stream(req)) {
          if (chunk.type === 'text') {
            text += chunk.delta;
            controller.enqueue({ type: 'text', delta: chunk.delta });
          } else if (chunk.type === 'tool_call') {
            const c = calls.get(chunk.index) ?? {
              id: chunk.id ?? `call_${chunk.index}`,
              name: '',
              arguments: '',
            };
            if (chunk.id) c.id = chunk.id;
            if (chunk.name) c.name = chunk.name;
            c.arguments += chunk.argumentsDelta;
            calls.set(chunk.index, c);
          } else {
            const toolCalls = [...calls.entries()].sort(([a], [b]) => a - b).map(([, c]) => c);
            for (const call of toolCalls) controller.enqueue({ type: 'tool_call', call });
            await meter({
              opts,
              model: chunk.model,
              usage: chunk.usage,
              latencyMs: performance.now() - started,
              error: null,
              generationId: chunk.generationId,
            });
            controller.enqueue({
              type: 'done',
              finishReason: chunk.finishReason,
              usage: chunk.usage,
              model: chunk.model,
            });
            resolveFinal({
              text,
              toolCalls,
              finishReason: chunk.finishReason,
              usage: chunk.usage,
              model: chunk.model,
            });
          }
        }
        controller.close();
      } catch (error) {
        const partial = [text, ...[...calls.values()].map((c) => c.arguments)].join('');
        await meter({
          opts,
          model: req.model,
          // Stopped before the provider reported usage: meter what was used so far (estimated).
          usage: estimateStreamUsage(req, partial),
          latencyMs: performance.now() - started,
          error,
          generationId: null,
        });
        const appError = isAppError(error) ? error : external('openrouter', error);
        logger.error({ task: opts.task, err: errorForLog(error) }, 'ai: stream failed');
        controller.enqueue({ type: 'error', code: appError.code, message: appError.message });
        controller.close();
        rejectFinal(appError);
      }
    },
  });
  return { events, final };
}

/** Encodes stream events as Server-Sent Events for a Response body. */
export function toSSE(events: ReadableStream<AiStreamEvent>): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return events.pipeThrough(
    new TransformStream<AiStreamEvent, Uint8Array>({
      transform(event, controller) {
        controller.enqueue(encoder.encode(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`));
      },
    }),
  );
}

/** Parses a tool call's arguments with the tool's zod schema (throws VALIDATION-like AppError). */
export function parseToolArguments<S extends z.ZodType>(tool: AiTool<S>, call: AiToolCall): z.output<S> {
  let json: unknown;
  try {
    json = call.arguments.trim() ? (JSON.parse(call.arguments) as unknown) : {};
  } catch {
    throw new AppError('VALIDATION', { message: `Invalid arguments for ${tool.name}.`, retryable: false });
  }
  const parsed = tool.parameters.safeParse(json);
  if (!parsed.success) {
    throw new AppError('VALIDATION', { message: `Invalid arguments for ${tool.name}.`, retryable: false });
  }
  return parsed.data;
}

/** The gateway namespace: `ai.generate`, `ai.generateObject`, `ai.stream` (aliases of the functions above). */
export const ai = {
  generate: generateText,
  generateText,
  generateObject,
  stream: streamText,
  streamText,
} as const;
