import 'server-only';
import { and, desc, eq, gte, inArray, sql } from 'drizzle-orm';
import { jobs, webhookEvents, type JobStatus } from '@/db/schema';
import { audit } from '@/lib/audit';
import type { AdminContext } from '@/lib/context';
import { addDays } from '@/lib/dates';
import { getDb, withTransaction, type Db } from '@/lib/db';
import { conflict, notFound } from '@/lib/errors';

export interface QueueHealth {
  byStatus: Record<JobStatus, number>;
  /** Jobs due now that no worker has picked up (queued/failed with runAt in the past). */
  overdue: number;
  /** Oldest due job's wait in seconds. */
  oldestWaitSec: number;
  /** Failed or dead in the last 24 hours. */
  failures24h: number;
  byName: {
    name: string;
    queued: number;
    running: number;
    succeeded: number;
    failed: number;
    dead: number;
  }[];
}

export async function queueHealth(db: Db = getDb(), now: Date = new Date()): Promise<QueueHealth> {
  const since = addDays(now, -7);
  const [statusRows, overdueRows, nameRows, fail] = await Promise.all([
    db
      .select({ status: jobs.status, n: sql<number>`count(*)::int` })
      .from(jobs)
      .groupBy(jobs.status),
    db
      .select({
        n: sql<number>`count(*)::int`,
        oldest: sql<string | null>`min(${jobs.runAt})`,
      })
      .from(jobs)
      .where(
        and(
          inArray(jobs.status, ['queued', 'failed']),
          sql`${jobs.runAt} < ${now.toISOString()}::timestamptz - interval '1 minute'`,
        ),
      ),
    db
      .select({
        name: jobs.name,
        queued: sql<number>`count(*) filter (where ${jobs.status} = 'queued')::int`,
        running: sql<number>`count(*) filter (where ${jobs.status} = 'running')::int`,
        succeeded: sql<number>`count(*) filter (where ${jobs.status} = 'succeeded')::int`,
        failed: sql<number>`count(*) filter (where ${jobs.status} = 'failed')::int`,
        dead: sql<number>`count(*) filter (where ${jobs.status} = 'dead')::int`,
      })
      .from(jobs)
      .where(gte(jobs.updatedAt, since))
      .groupBy(jobs.name)
      .orderBy(desc(sql`count(*)`))
      .limit(50),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(jobs)
      .where(and(inArray(jobs.status, ['failed', 'dead']), gte(jobs.updatedAt, addDays(now, -1)))),
  ]);
  const byStatus: Record<JobStatus, number> = {
    queued: 0,
    running: 0,
    succeeded: 0,
    failed: 0,
    skipped: 0,
    dead: 0,
    cancelled: 0,
  };
  for (const r of statusRows) byStatus[r.status] = r.n;
  const oldest = overdueRows[0]?.oldest ? new Date(overdueRows[0].oldest) : null;
  return {
    byStatus,
    overdue: overdueRows[0]?.n ?? 0,
    oldestWaitSec: oldest ? Math.max(0, Math.round((now.getTime() - oldest.getTime()) / 1000)) : 0,
    failures24h: fail[0]?.n ?? 0,
    byName: nameRows,
  };
}

export interface ProblemJob {
  id: string;
  name: string;
  status: JobStatus;
  attempts: number;
  maxAttempts: number;
  lastError: string | null;
  feature: string | null;
  orgId: string | null;
  runAt: Date;
  updatedAt: Date;
}

/** Failed (will retry) and dead jobs, newest first. */
export async function problemJobs(
  opts: { limit: number; offset: number; status?: 'failed' | 'dead' },
  db: Db = getDb(),
): Promise<{ rows: ProblemJob[]; total: number }> {
  const where = opts.status ? eq(jobs.status, opts.status) : inArray(jobs.status, ['failed', 'dead']);
  const [rows, [t]] = await Promise.all([
    db
      .select({
        id: jobs.id,
        name: jobs.name,
        status: jobs.status,
        attempts: jobs.attempts,
        maxAttempts: jobs.maxAttempts,
        lastError: jobs.lastError,
        feature: jobs.feature,
        orgId: jobs.orgId,
        runAt: jobs.runAt,
        updatedAt: jobs.updatedAt,
      })
      .from(jobs)
      .where(where)
      .orderBy(desc(jobs.updatedAt))
      .limit(opts.limit)
      .offset(opts.offset),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(jobs)
      .where(where),
  ]);
  return { rows, total: t?.n ?? 0 };
}

/** Puts a failed/dead/cancelled job back in the queue to run now (one more attempt). */
export async function retryJob(ctx: AdminContext, input: { jobId: string }): Promise<void> {
  await withTransaction(async (tx) => {
    const [job] = await tx.select().from(jobs).where(eq(jobs.id, input.jobId)).limit(1);
    if (!job) throw notFound('Job');
    if (!['failed', 'dead', 'cancelled', 'skipped'].includes(job.status)) {
      throw conflict('Only failed, dead, skipped or cancelled jobs can be retried.');
    }
    await tx
      .update(jobs)
      .set({
        status: 'queued',
        runAt: new Date(),
        maxAttempts: Math.max(job.maxAttempts, job.attempts + 1),
        lockedAt: null,
        lockedBy: null,
        finishedAt: null,
        updatedAt: new Date(),
      })
      .where(eq(jobs.id, job.id));
    await audit(
      { userId: ctx.userId, orgId: job.orgId },
      'job.retried',
      { type: 'job', id: job.id },
      { name: job.name, status: { from: job.status, to: 'queued' } },
      { db: tx },
    );
  });
}

/** Cancels a queued or failed (waiting to retry) job. Running jobs can't be cancelled. */
export async function cancelJob(ctx: AdminContext, input: { jobId: string }): Promise<void> {
  await withTransaction(async (tx) => {
    const [job] = await tx.select().from(jobs).where(eq(jobs.id, input.jobId)).limit(1);
    if (!job) throw notFound('Job');
    if (!['queued', 'failed'].includes(job.status)) {
      throw conflict('Only queued jobs or jobs waiting to retry can be cancelled.');
    }
    await tx
      .update(jobs)
      .set({ status: 'cancelled', finishedAt: new Date(), updatedAt: new Date() })
      .where(eq(jobs.id, job.id));
    await audit(
      { userId: ctx.userId, orgId: job.orgId },
      'job.cancelled',
      { type: 'job', id: job.id },
      { name: job.name, status: { from: job.status, to: 'cancelled' } },
      { db: tx },
    );
  });
}

export interface WebhookRow {
  id: string;
  provider: string;
  eventType: string;
  status: string;
  error: string | null;
  orgId: string | null;
  jobId: string | null;
  receivedAt: Date;
  processedAt: Date | null;
}

export async function recentWebhooks(
  opts: { limit: number; offset: number; failedOnly?: boolean },
  db: Db = getDb(),
): Promise<{ rows: WebhookRow[]; total: number; failures7d: number; received24h: number }> {
  const where = opts.failedOnly ? eq(webhookEvents.status, 'failed') : undefined;
  const now = new Date();
  const [rows, [t], [stats]] = await Promise.all([
    db
      .select({
        id: webhookEvents.id,
        provider: webhookEvents.provider,
        eventType: webhookEvents.eventType,
        status: webhookEvents.status,
        error: webhookEvents.error,
        orgId: webhookEvents.orgId,
        jobId: webhookEvents.jobId,
        receivedAt: webhookEvents.receivedAt,
        processedAt: webhookEvents.processedAt,
      })
      .from(webhookEvents)
      .where(where)
      .orderBy(desc(webhookEvents.receivedAt))
      .limit(opts.limit)
      .offset(opts.offset),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(webhookEvents)
      .where(where),
    db
      .select({
        failures7d: sql<number>`count(*) filter (where ${webhookEvents.status} = 'failed' and ${webhookEvents.receivedAt} >= ${addDays(now, -7).toISOString()}::timestamptz)::int`,
        received24h: sql<number>`count(*) filter (where ${webhookEvents.receivedAt} >= ${addDays(now, -1).toISOString()}::timestamptz)::int`,
      })
      .from(webhookEvents),
  ]);
  return { rows, total: t?.n ?? 0, failures7d: stats?.failures7d ?? 0, received24h: stats?.received24h ?? 0 };
}
