import 'server-only';
import { z } from 'zod';
import { addDays, fromZonedDateTime, toDateKey } from '@/lib/dates';
import { resolveEffectiveFeatures } from '@/lib/features';
import { defineJob, enqueue } from '@/lib/jobs';
import { zId } from '@/lib/validation';
import { teachingPairs } from './data';
import { computeFlags } from './flags';

const NIGHTLY_ZONE = 'Asia/Kolkata';
const NIGHTLY_TIME = '01:30';

/** Recomputes one teacher's falling-behind flags. The runner skips it when the feature is off for that teacher. */
export const computeFlagsJob = defineJob({
  name: 'student_insights.compute',
  feature: 'student_insights',
  schema: z.object({ orgId: zId('org'), teacherId: zId('usr') }),
  maxAttempts: 3,
  handler: async ({ orgId, teacherId }) => {
    const { effective } = await resolveEffectiveFeatures({ userId: teacherId, orgId });
    if (!effective.has('student_insights')) return { skipped: true };
    return computeFlags({ orgId, teacherId, features: effective });
  },
});

/** Queues a recompute soon (coalesced to one per teacher per 5 minutes). Call after events that change risk. */
export function enqueueRecompute(orgId: string, teacherId: string) {
  const bucket = Math.floor(Date.now() / 300_000);
  return enqueue(
    computeFlagsJob,
    { orgId, teacherId },
    {
      delayMs: 60_000,
      dedupeKey: `student_insights.compute:${orgId}:${teacherId}:${bucket}`,
      orgId,
      teacherId,
    },
  );
}

/** Next nightly run (01:30 India time) after `now`. */
export function nextNightlyRun(now = new Date()): Date {
  const today = fromZonedDateTime(toDateKey(now, NIGHTLY_ZONE), NIGHTLY_TIME, NIGHTLY_ZONE);
  return today.getTime() > now.getTime()
    ? today
    : fromZonedDateTime(toDateKey(addDays(now, 1), NIGHTLY_ZONE), NIGHTLY_TIME, NIGHTLY_ZONE);
}

/** Schedules the nightly sweep (idempotent per night). */
export function scheduleNightly(now = new Date()) {
  const runAt = nextNightlyRun(now);
  return enqueue(nightlySweepJob, {}, { runAt, dedupeKey: `student_insights.nightly:${runAt.toISOString()}` });
}

/**
 * The nightly sweep: queues a recompute for every teacher with batches (each one re-checks the feature), then
 * schedules the next night. Self-perpetuating; started by the seed and by visits to the Students page.
 */
export const nightlySweepJob = defineJob({
  name: 'student_insights.nightly',
  feature: 'student_insights',
  schema: z.object({}),
  maxAttempts: 3,
  handler: async () => {
    const now = new Date();
    const pairs = await teachingPairs();
    const night = toDateKey(now, NIGHTLY_ZONE);
    for (const p of pairs) {
      await enqueue(
        computeFlagsJob,
        { orgId: p.orgId, teacherId: p.teacherId },
        {
          dedupeKey: `student_insights.compute:${p.orgId}:${p.teacherId}:night-${night}`,
          orgId: p.orgId,
          teacherId: p.teacherId,
        },
      );
    }
    await scheduleNightly(now);
    return { teachers: pairs.length };
  },
});
