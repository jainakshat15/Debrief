import 'server-only';
import { hostname } from 'node:os';
import { and, asc, eq, inArray, lt, lte, sql } from 'drizzle-orm';
import { jobs } from '@/db/schema';
import { getDb } from '@/lib/db';
import { getEnv } from '@/lib/env';
import { isAppError } from '@/lib/errors';
import { isFeatureEnabledFor, isPlatformEnabled, teacherHasAccess } from '@/lib/features/engine';
import { isFeatureKey } from '@/lib/features/keys';
import { idFor } from '@/lib/ids';
import { childLogger, errorForLog, logger } from '@/lib/logger';
import type { JobDefinition, JobRegistry } from './define';
import type { Scheduler } from './schedule';

type JobRow = typeof jobs.$inferSelect;
export type JobOutcome = 'succeeded' | 'failed' | 'dead' | 'skipped';

export interface DrainStats {
  claimed: number;
  succeeded: number;
  failed: number;
  dead: number;
  skipped: number;
  reaped: number;
  durationMs: number;
}

const ERROR_MAX = 2000;

export function newWorkerId(): string {
  return `${hostname()}:${process.pid}:${idFor('job').slice(-6)}`;
}

/** Claims up to `limit` due jobs whose names are in the registry (`FOR UPDATE SKIP LOCKED`). */
export async function claimJobs(registry: JobRegistry, workerId: string, limit: number): Promise<JobRow[]> {
  if (limit <= 0 || registry.size === 0) return [];
  const db = getDb();
  const due = db
    .select({ id: jobs.id })
    .from(jobs)
    .where(
      and(
        inArray(jobs.status, ['queued', 'failed']),
        lte(jobs.runAt, sql`now()`),
        inArray(jobs.name, [...registry.keys()]),
      ),
    )
    .orderBy(asc(jobs.runAt))
    .limit(limit)
    .for('update', { skipLocked: true });
  return db
    .update(jobs)
    .set({
      status: 'running',
      lockedAt: sql`now()`,
      lockedBy: workerId,
      attempts: sql`${jobs.attempts} + 1`,
    })
    .where(inArray(jobs.id, due))
    .returning();
}

/** Returns jobs stuck in `running` (worker died) to the queue, or dead-letters them if out of attempts. */
export async function reapStuckJobs(lockTimeoutMs = getEnv().jobs.lockTimeoutMs): Promise<number> {
  const cutoff = new Date(Date.now() - lockTimeoutMs);
  const rows = await getDb()
    .update(jobs)
    .set({
      status: sql`case when ${jobs.attempts} >= ${jobs.maxAttempts} then 'dead'::job_status else 'failed'::job_status end`,
      runAt: sql`now()`,
      lockedAt: null,
      lockedBy: null,
      lastError: 'Timed out: the worker running this job stopped responding.',
    })
    .where(and(eq(jobs.status, 'running'), lt(jobs.lockedAt, cutoff)))
    .returning({ id: jobs.id });
  if (rows.length) logger.warn({ count: rows.length }, 'jobs: reaped stuck jobs');
  return rows.length;
}

async function finish(
  row: JobRow,
  workerId: string,
  patch: Partial<typeof jobs.$inferInsert>,
): Promise<void> {
  await getDb()
    .update(jobs)
    .set({ lockedAt: null, lockedBy: null, ...patch })
    .where(and(eq(jobs.id, row.id), eq(jobs.status, 'running'), eq(jobs.lockedBy, workerId)));
}

function safeErrorText(error: unknown): string {
  const text = isAppError(error)
    ? `${error.code}: ${error.message}${error.cause instanceof Error ? ` (cause: ${error.cause.message})` : ''}`
    : error instanceof Error
      ? `${error.name}: ${error.message}`
      : String(error);
  return text.slice(0, ERROR_MAX);
}

/** Non-retryable business errors dead-letter immediately. */
function isPermanent(error: unknown): boolean {
  return isAppError(error) && !error.retryable;
}

function toJsonValue(value: unknown): unknown {
  if (value === undefined) return null;
  try {
    return JSON.parse(JSON.stringify(value)) as unknown;
  } catch {
    return null;
  }
}

/**
 * Access + feature re-check before running. A job that belongs to a teacher in a workspace (`teacherId` + `orgId`)
 * is skipped once the teacher lost access (membership ended, account disabled, workspace suspended); a feature job is
 * skipped when its feature is off for that teacher (or on the platform, without a teacher). `alwaysRun` jobs decide
 * for themselves.
 */
async function jobAllowed(def: JobDefinition, row: JobRow): Promise<{ ok: true } | { ok: false; reason: string }> {
  if (def.alwaysRun) return { ok: true };
  if (row.teacherId && row.orgId && !(await teacherHasAccess({ teacherId: row.teacherId, orgId: row.orgId }))) {
    return { ok: false, reason: 'no_access' };
  }
  const feature = def.feature ?? (row.feature && isFeatureKey(row.feature) ? row.feature : null);
  if (!feature) return { ok: true };
  const on = row.teacherId
    ? await isFeatureEnabledFor({ teacherId: row.teacherId, orgId: row.orgId }, feature)
    : await isPlatformEnabled(feature, { orgId: row.orgId });
  return on ? { ok: true } : { ok: false, reason: 'feature_off' };
}

/** Runs one claimed job to completion and records the outcome. Never throws. */
export async function runClaimedJob(
  registry: JobRegistry,
  row: JobRow,
  workerId: string,
  shutdown?: AbortSignal,
): Promise<JobOutcome> {
  const log = childLogger({ job: row.name, jobId: row.id, orgId: row.orgId, attempt: row.attempts });
  const def = registry.get(row.name);
  if (!def) {
    await finish(row, workerId, { status: 'dead', lastError: `No handler registered for ${row.name}` });
    return 'dead';
  }

  // Feature first: a job for a feature that is off is skipped whatever its payload.
  try {
    const allowed = await jobAllowed(def, row);
    if (!allowed.ok) {
      log.info({ feature: def.feature, reason: allowed.reason }, 'jobs: not allowed any more, skipping');
      await finish(row, workerId, { status: 'skipped', result: { skipped: allowed.reason }, finishedAt: new Date() });
      return 'skipped';
    }
  } catch (error) {
    return fail(row, def, workerId, error, log);
  }

  const parsed = def.schema.safeParse(row.payload);
  if (!parsed.success) {
    log.error({ issues: parsed.error.issues.length }, 'jobs: invalid payload, dead-lettering');
    await finish(row, workerId, {
      status: 'dead',
      lastError: `Invalid payload: ${parsed.error.message}`.slice(0, ERROR_MAX),
    });
    return 'dead';
  }

  const controller = new AbortController();
  const onShutdown = () => controller.abort(new Error('Worker shutting down'));
  shutdown?.addEventListener('abort', onShutdown, { once: true });
  const timer = setTimeout(
    () => controller.abort(new Error(`Job timed out after ${def.timeoutMs}ms`)),
    def.timeoutMs,
  );
  const started = Date.now();
  try {
    const result = await Promise.race([
      def.handler(parsed.data, {
        jobId: row.id,
        name: row.name,
        attempt: row.attempts,
        maxAttempts: row.maxAttempts,
        orgId: row.orgId,
        teacherId: row.teacherId,
        log,
        signal: controller.signal,
      }),
      new Promise<never>((_, reject) => {
        controller.signal.addEventListener('abort', () => reject(controller.signal.reason), { once: true });
      }),
    ]);
    await finish(row, workerId, {
      status: 'succeeded',
      result: toJsonValue(result),
      lastError: null,
      finishedAt: new Date(),
    });
    log.info({ ms: Date.now() - started }, 'jobs: succeeded');
    return 'succeeded';
  } catch (error) {
    return fail(row, def, workerId, error, log);
  } finally {
    clearTimeout(timer);
    shutdown?.removeEventListener('abort', onShutdown);
  }
}

async function fail(
  row: JobRow,
  def: JobDefinition,
  workerId: string,
  error: unknown,
  log: ReturnType<typeof childLogger>,
): Promise<JobOutcome> {
  const lastError = safeErrorText(error);
  if (isPermanent(error) || row.attempts >= row.maxAttempts) {
    log.error({ err: errorForLog(error) }, 'jobs: dead-lettered');
    await finish(row, workerId, { status: 'dead', lastError, finishedAt: new Date() });
    return 'dead';
  }
  const delay = def.backoff(row.attempts);
  log.warn({ err: errorForLog(error), retryInMs: delay }, 'jobs: failed, will retry');
  await finish(row, workerId, { status: 'failed', lastError, runAt: new Date(Date.now() + delay) });
  return 'failed';
}

export interface DrainOptions {
  /** Max jobs to process (default 50). */
  max?: number;
  /** Stop claiming after this long (default 50s, under a serverless function's limit). */
  timeMs?: number;
  concurrency?: number;
  workerId?: string;
  /** Recurring jobs: queues the next run of each schedule before draining. */
  scheduler?: Scheduler;
}

/** Processes due jobs until none are left or a limit is hit. Used by /api/cron/jobs and inline mode. */
export async function drainJobs(registry: JobRegistry, options: DrainOptions = {}): Promise<DrainStats> {
  const started = Date.now();
  const max = options.max ?? 50;
  const timeMs = options.timeMs ?? 50_000;
  const concurrency = Math.max(1, options.concurrency ?? getEnv().jobs.concurrency);
  const workerId = options.workerId ?? newWorkerId();
  const stats: DrainStats = {
    claimed: 0,
    succeeded: 0,
    failed: 0,
    dead: 0,
    skipped: 0,
    reaped: 0,
    durationMs: 0,
  };

  if (options.scheduler) await options.scheduler.tick();
  stats.reaped = await reapStuckJobs();
  while (stats.claimed < max && Date.now() - started < timeMs) {
    const batch = await claimJobs(registry, workerId, Math.min(concurrency, max - stats.claimed));
    if (batch.length === 0) break;
    stats.claimed += batch.length;
    const outcomes = await Promise.all(batch.map((row) => runClaimedJob(registry, row, workerId)));
    for (const o of outcomes) stats[o] += 1;
  }
  stats.durationMs = Date.now() - started;
  return stats;
}

export interface WorkerOptions {
  concurrency?: number;
  pollMs?: number;
  /** Abort to stop: no new claims, in-flight jobs get `graceMs` to finish, then are aborted. */
  signal: AbortSignal;
  graceMs?: number;
  /** Recurring jobs: ticked on every poll (cheap; the database is touched once per period). */
  scheduler?: Scheduler;
}

/** Long-running poll loop for Docker/VM deployments (`npm run worker`). */
export async function runWorker(registry: JobRegistry, options: WorkerOptions): Promise<void> {
  const env = getEnv();
  const concurrency = Math.max(1, options.concurrency ?? env.jobs.concurrency);
  const pollMs = options.pollMs ?? env.jobs.pollMs;
  const graceMs = options.graceMs ?? 25_000;
  const workerId = newWorkerId();
  const inFlight = new Set<Promise<JobOutcome>>();
  const hardStop = new AbortController();
  let lastReap = 0;

  logger.info({ workerId, concurrency, pollMs, jobs: [...registry.keys()] }, 'worker: started');
  while (!options.signal.aborted) {
    try {
      if (Date.now() - lastReap > 60_000) {
        await reapStuckJobs();
        lastReap = Date.now();
      }
      if (options.scheduler) await options.scheduler.tick();
      const free = concurrency - inFlight.size;
      const claimed = free > 0 ? await claimJobs(registry, workerId, free) : [];
      for (const row of claimed) {
        const p = runClaimedJob(registry, row, workerId, hardStop.signal).finally(() => inFlight.delete(p));
        inFlight.add(p);
      }
      if (claimed.length === 0) await sleep(pollMs, options.signal);
      else if (inFlight.size >= concurrency) await Promise.race(inFlight);
    } catch (error) {
      logger.error({ err: errorForLog(error) }, 'worker: loop error');
      await sleep(Math.max(pollMs, 2000), options.signal);
    }
  }

  logger.info({ inFlight: inFlight.size }, 'worker: stopping, waiting for in-flight jobs');
  const grace = setTimeout(() => hardStop.abort(), graceMs);
  await Promise.allSettled([...inFlight]);
  clearTimeout(grace);
  logger.info('worker: stopped');
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const t = setTimeout(done, ms);
    function done() {
      clearTimeout(t);
      signal.removeEventListener('abort', done);
      resolve();
    }
    signal.addEventListener('abort', done, { once: true });
  });
}
