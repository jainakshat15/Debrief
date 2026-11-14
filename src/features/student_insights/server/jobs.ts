import 'server-only';
import { z } from 'zod';
import { toDateKey } from '@/lib/dates';
import { resolveEffectiveFeatures } from '@/lib/features';
import { defineJob, defineSchedule, enqueue } from '@/lib/jobs';
import { zId } from '@/lib/validation';
import { teachingPairs } from './data';
import { computeFlags } from './flags';

const NIGHTLY_ZONE = 'Asia/Kolkata';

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

/**
 * The nightly sweep: queues a recompute for every teacher with batches (each one re-checks the feature). Runs at
 * 01:30 India time from the schedule registry (`nightlySchedule`).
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
    return { teachers: pairs.length };
  },
});

/** 01:30 India time, every night. */
export const nightlySchedule = defineSchedule({ job: nightlySweepJob, cron: '30 1 * * *', timeZone: NIGHTLY_ZONE });
