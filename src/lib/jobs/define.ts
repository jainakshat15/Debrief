import type { z } from 'zod';
import type { FeatureKey } from '@/lib/features/keys';
import type { Logger } from '@/lib/logger';

export interface JobContext {
  jobId: string;
  name: string;
  /** 1-based attempt number. */
  attempt: number;
  maxAttempts: number;
  orgId: string | null;
  teacherId: string | null;
  log: Logger;
  /** Aborted when the job times out or the worker shuts down. */
  signal: AbortSignal;
}

export type Backoff = (attempt: number) => number;

/** A registered job. `handler` uses method syntax so concrete jobs fit `JobDefinition` (bivariant params). */
export interface JobDefinition<S extends z.ZodType = z.ZodType> {
  readonly name: string;
  readonly feature: FeatureKey | null;
  /** The runner skips its feature and access re-checks; the handler checks what it needs (cleanup work). */
  readonly alwaysRun: boolean;
  readonly schema: S;
  readonly maxAttempts: number;
  readonly timeoutMs: number;
  readonly backoff: Backoff;
  handler(payload: z.output<S>, ctx: JobContext): Promise<unknown>;
}

export interface DefineJobInput<S extends z.ZodType> {
  /** Unique, "<feature>.<verb>" (e.g. "recording.webhook", "summaries.generate"). */
  name: string;
  /** When set, the job re-checks the feature for its owning teacher before running and completes as `skipped` if off. */
  feature?: FeatureKey;
  /**
   * Run even when the feature is off or the owning teacher lost access (default false). For cleanup that must happen
   * exactly then — e.g. removing a scheduled recording bot. The handler must gate anything that creates or bills.
   */
  alwaysRun?: boolean;
  schema: S;
  handler: (payload: z.output<S>, ctx: JobContext) => Promise<unknown>;
  /** Default 5. */
  maxAttempts?: number;
  /** Default 5 minutes. */
  timeoutMs?: number;
  /** Delay before retry n (1-based); default exponential from 15s up to 1h with jitter. */
  backoff?: Backoff | { baseMs: number; maxMs: number };
}

export function exponentialBackoff(baseMs = 15_000, maxMs = 3_600_000, jitter = 0.2): Backoff {
  return (attempt) => {
    const raw = Math.min(maxMs, baseMs * 2 ** Math.max(0, attempt - 1));
    const delta = raw * jitter * (Math.random() * 2 - 1);
    return Math.max(0, Math.round(raw + delta));
  };
}

/**
 * The only way to define background work:
 *
 *   export const generateSummary = defineJob({
 *     name: 'summaries.generate', feature: 'summaries', schema: z.object({ classId: zId('cls') }),
 *     handler: async ({ classId }, ctx) => { … },
 *   });
 *
 * Handlers must be idempotent (webhooks and retries deliver twice). Register the job in the feature's `jobs.ts`.
 */
export function defineJob<S extends z.ZodType>(input: DefineJobInput<S>): JobDefinition<S> {
  const backoff =
    typeof input.backoff === 'function'
      ? input.backoff
      : input.backoff
        ? exponentialBackoff(input.backoff.baseMs, input.backoff.maxMs)
        : exponentialBackoff();
  return {
    name: input.name,
    feature: input.feature ?? null,
    alwaysRun: input.alwaysRun ?? false,
    schema: input.schema,
    maxAttempts: input.maxAttempts ?? 5,
    timeoutMs: input.timeoutMs ?? 5 * 60_000,
    backoff,
    handler: input.handler,
  };
}

export type JobRegistry = ReadonlyMap<string, JobDefinition>;

/** Builds a registry, rejecting duplicate names. */
export function createJobRegistry(list: readonly JobDefinition[]): JobRegistry {
  const map = new Map<string, JobDefinition>();
  for (const job of list) {
    if (map.has(job.name)) throw new Error(`Duplicate job name: ${job.name}`);
    map.set(job.name, job);
  }
  return map;
}
