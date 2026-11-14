import 'server-only';
import { asc, eq } from 'drizzle-orm';
import { aiTiers, teacherProfiles } from '@/db/schema';
import { getDb } from '@/lib/db';

/**
 * Model tiers. Teachers pick a tier; the admin maps each tier to an OpenRouter model per task kind and may add tiers
 * (rows in `ai_tiers` override these defaults by key). A workspace may cap the tier (`organizations.aiMaxTier`).
 *
 * Defaults chosen from https://openrouter.ai/api/v1/models (2026-11): economy = small fast model with a cheap
 * long-context model, standard = Claude Sonnet class, premium = Claude Opus class. All support structured outputs
 * and tool calling.
 */
export const AI_TASK_KINDS = ['chat', 'generate', 'long_context'] as const;
export type AiTaskKind = (typeof AI_TASK_KINDS)[number];

export interface AiTier {
  key: string;
  label: string;
  description: string;
  rank: number;
  models: Record<AiTaskKind, string>;
}

export const DEFAULT_TIER_KEY = 'standard';

export const DEFAULT_AI_TIERS: readonly AiTier[] = [
  {
    key: 'economy',
    label: 'Economy',
    description: 'Fast and low cost. Good for short summaries and simple practice.',
    rank: 1,
    models: {
      chat: 'anthropic/claude-haiku-5.5',
      generate: 'anthropic/claude-haiku-5.5',
      long_context: 'google/gemini-3.8-flash',
    },
  },
  {
    key: 'standard',
    label: 'Standard',
    description: 'Balanced quality and cost. Recommended for most teachers.',
    rank: 2,
    models: {
      chat: 'anthropic/claude-sonnet-5.5',
      generate: 'anthropic/claude-sonnet-5.5',
      long_context: 'anthropic/claude-sonnet-5.5',
    },
  },
  {
    key: 'premium',
    label: 'Premium',
    description: 'Best quality for long classes and detailed content.',
    rank: 3,
    models: {
      chat: 'anthropic/claude-opus-5.5',
      generate: 'anthropic/claude-opus-5.5',
      long_context: 'anthropic/claude-opus-5.5',
    },
  },
];

/** Merges admin overrides (active rows) over the defaults. Pure. */
export function mergeTiers(
  defaults: readonly AiTier[],
  rows: readonly {
    key: string;
    label: string;
    description: string | null;
    rank: number;
    chatModel: string;
    generateModel: string;
    longContextModel: string;
    active: boolean;
  }[],
): AiTier[] {
  const byKey = new Map(defaults.map((t) => [t.key, t]));
  for (const r of rows) {
    if (!r.active) {
      byKey.delete(r.key);
      continue;
    }
    byKey.set(r.key, {
      key: r.key,
      label: r.label,
      description: r.description ?? byKey.get(r.key)?.description ?? '',
      rank: r.rank,
      models: { chat: r.chatModel, generate: r.generateModel, long_context: r.longContextModel },
    });
  }
  return [...byKey.values()].sort((a, b) => a.rank - b.rank);
}

/**
 * The tier a teacher actually gets: their chosen tier (or the default), capped by the workspace's max tier.
 * Falls back to the highest tier not above the cap. Pure.
 */
export function effectiveTier(
  tiers: readonly AiTier[],
  chosen: string | null,
  orgMax: string | null,
): AiTier {
  if (tiers.length === 0) throw new Error('No AI tiers configured');
  const sorted = [...tiers].sort((a, b) => a.rank - b.rank);
  const pick =
    sorted.find((t) => t.key === chosen) ?? sorted.find((t) => t.key === DEFAULT_TIER_KEY) ?? sorted[0]!;
  const cap = orgMax ? sorted.find((t) => t.key === orgMax) : undefined;
  if (!cap || pick.rank <= cap.rank) return pick;
  return [...sorted].reverse().find((t) => t.rank <= cap.rank) ?? sorted[0]!;
}

export function modelFor(tier: AiTier, kind: AiTaskKind): string {
  return tier.models[kind];
}

// ---------------------------------------------------------------- store (short TTL cache; admin edits invalidate)

const TTL_MS = 30_000;
let cache: { at: number; tiers: AiTier[] } | null = null;

export async function loadAiTiers(): Promise<AiTier[]> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.tiers;
  const rows = await getDb().select().from(aiTiers).orderBy(asc(aiTiers.rank));
  const tiers = mergeTiers(DEFAULT_AI_TIERS, rows);
  cache = { at: Date.now(), tiers };
  return tiers;
}

/** Call after the admin edits `ai_tiers`. */
export function invalidateAiTierCache(): void {
  cache = null;
}

/** The tier a teacher gets in a workspace (their choice capped by the workspace). Used by contexts and jobs. */
export async function resolveTeacherAiTier(teacherId: string, orgMaxTier: string | null): Promise<AiTier> {
  const [profile] = await getDb()
    .select({ aiTier: teacherProfiles.aiTier })
    .from(teacherProfiles)
    .where(eq(teacherProfiles.userId, teacherId))
    .limit(1);
  return effectiveTier(await loadAiTiers(), profile?.aiTier ?? null, orgMaxTier);
}
