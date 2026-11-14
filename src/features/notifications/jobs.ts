import 'server-only';
import { z } from 'zod';
import { defineJob, enqueue, type JobDefinition } from '@/lib/jobs';
import { toDateKey } from '@/lib/dates';
import { DIGEST_TIME_ZONE, nextDigestAt, runDailyDigest } from './server/digest';

/**
 * Daily digest. There is no cron scheduler for feature jobs, so the job schedules its next run itself (dedupe key
 * per day, so it is safe to call `ensureDigestScheduled()` as often as we like). The platform switch is re-checked
 * by the runner (`feature: 'notifications'`, no teacher); per-notification gating is applied inside.
 */
export const dailyDigestJob = defineJob({
  name: 'notifications.daily_digest',
  feature: 'notifications',
  schema: z.object({ day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }),
  maxAttempts: 3,
  handler: async () => {
    const result = await runDailyDigest(new Date());
    await ensureDigestScheduled(new Date(Date.now() + 60_000));
    return result;
  },
});

/** Queues the next daily digest (idempotent). */
export async function ensureDigestScheduled(after: Date = new Date()): Promise<void> {
  const runAt = nextDigestAt(after);
  await enqueue(
    dailyDigestJob,
    { day: toDateKey(runAt, DIGEST_TIME_ZONE) },
    { runAt, dedupeKey: `notifications.daily_digest:${toDateKey(runAt, DIGEST_TIME_ZONE)}` },
  );
}

/** Background jobs of this module (defineJob). Aggregated in src/features/jobs.ts. */
export const jobs: readonly JobDefinition[] = [dailyDigestJob];
