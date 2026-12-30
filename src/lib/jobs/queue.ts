import 'server-only';
import { eq } from 'drizzle-orm';
import { after } from 'next/server';
import type { z } from 'zod';
import { jobs } from '@/db/schema';
import { getDb, type Db } from '@/lib/db';
import { getEnv } from '@/lib/env';
import { fromZodError } from '@/lib/errors';
import { errorForLog, logger } from '@/lib/logger';
import type { JobDefinition, JobRegistry } from './define';

export interface EnqueueOptions {
  /** Run at this time (default now). */
  runAt?: Date;
  /** Or run after this many ms. */
  delayMs?: number;
  /** Idempotency: a second enqueue with the same key (in any state) is a no-op. */
  dedupeKey?: string;
  orgId?: string | null;
  /** The teacher the work belongs to; required for feature re-checks of feature jobs. */
  teacherId?: string | null;
  maxAttempts?: number;
  /** Enqueue inside an existing transaction so the job only exists if the transaction commits. */
  db?: Db;
}

export interface EnqueueResult {
  id: string;
  /** True when a job with the same dedupeKey already existed. */
  deduped: boolean;
}

/**
 * Adds a job to the queue. Prefer passing the job definition (payload is type-checked and validated):
 *
 *   await enqueue(generateSummary, { classId }, { orgId, teacherId, dedupeKey: `summary:${classId}` });
 */
export async function enqueue<S extends z.ZodType>(
  job: JobDefinition<S>,
  payload: z.input<S>,
  options?: EnqueueOptions,
): Promise<EnqueueResult>;
export async function enqueue(
  name: string,
  payload: unknown,
  options?: EnqueueOptions,
): Promise<EnqueueResult>;
export async function enqueue(
  jobOrName: JobDefinition | string,
  payload: unknown,
  options: EnqueueOptions = {},
): Promise<EnqueueResult> {
  let name: string;
  let feature: string | null = null;
  let maxAttempts = options.maxAttempts ?? 5;
  if (typeof jobOrName === 'string') {
    name = jobOrName;
  } else {
    name = jobOrName.name;
    feature = jobOrName.feature;
    maxAttempts = options.maxAttempts ?? jobOrName.maxAttempts;
    const parsed = jobOrName.schema.safeParse(payload);
    if (!parsed.success) throw fromZodError(parsed.error, `Invalid payload for job ${name}.`);
  }
  const db = options.db ?? getDb();
  const runAt = options.runAt ?? new Date(Date.now() + (options.delayMs ?? 0));

  const inserted = await db
    .insert(jobs)
    .values({
      name,
      payload: payload ?? {},
      runAt,
      maxAttempts,
      feature,
      dedupeKey: options.dedupeKey ?? null,
      orgId: options.orgId ?? null,
      teacherId: options.teacherId ?? null,
    })
    .onConflictDoNothing({ target: jobs.dedupeKey })
    .returning({ id: jobs.id });

  const row = inserted[0];
  if (row) {
    kickInline(runAt);
    return { id: row.id, deduped: false };
  }
  if (!options.dedupeKey) throw new Error('enqueue: insert returned no row');
  const [existing] = await db
    .select({ id: jobs.id })
    .from(jobs)
    .where(eq(jobs.dedupeKey, options.dedupeKey))
    .limit(1);
  if (!existing) throw new Error('enqueue: dedupe conflict but no existing job');
  return { id: existing.id, deduped: true };
}

// ---------------------------------------------------------------- inline mode (PGlite dev / JOBS_INLINE=true)

const globalForJobs = globalThis as unknown as {
  __debriefJobRegistry?: JobRegistry;
  __debriefInlineDrain?: (() => Promise<void>) | null;
};

/** Registers the app's job registry for inline mode (called from instrumentation and the worker). */
export function setJobRegistry(registry: JobRegistry, drain: (() => Promise<void>) | null): void {
  globalForJobs.__debriefJobRegistry = registry;
  globalForJobs.__debriefInlineDrain = drain;
}

export function getRegisteredJobRegistry(): JobRegistry | null {
  return globalForJobs.__debriefJobRegistry ?? null;
}

const ACTIVITY_MS = 60_000;
let lastActivity = 0;

/**
 * On Vercel nothing polls for delayed jobs (class reminders, retries), so each signed-in request may run the due ones
 * after its response: at most once a minute per instance. The daily cron catches what is left.
 */
export function runDueJobsOnActivity(now = Date.now()): void {
  if (!getEnv().jobs.serverless || now - lastActivity < ACTIVITY_MS) return;
  lastActivity = now;
  kickInline(new Date());
}

/** Something a job was waiting for has arrived: run it now instead of at the next activity. */
export function runDueJobsNow(): void {
  kickInline(new Date());
}

/** In inline mode, runs due jobs after the current response (or soon, outside a request). */
function kickInline(runAt: Date): void {
  const drain = globalForJobs.__debriefInlineDrain;
  if (!drain || !getEnv().jobs.inline || runAt.getTime() > Date.now() + 1000) return;
  const run = () =>
    drain().catch((error: unknown) => logger.error({ err: errorForLog(error) }, 'jobs: inline drain failed'));
  try {
    after(run);
  } catch {
    setTimeout(run, 25);
  }
}
