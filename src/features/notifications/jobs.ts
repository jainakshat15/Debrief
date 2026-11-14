import 'server-only';
import { z } from 'zod';
import { defineJob, defineSchedule, type JobDefinition, type ScheduleDefinition } from '@/lib/jobs';
import { toDateKey } from '@/lib/dates';
import { DIGEST_CRON, DIGEST_TIME_ZONE, runDailyDigest } from './server/digest';

/**
 * Daily digest, queued by the schedule registry (`digestSchedule`, once per day). The platform switch is re-checked
 * by the runner (`feature: 'notifications'`, no teacher); per-notification gating is applied inside.
 */
export const dailyDigestJob = defineJob({
  name: 'notifications.daily_digest',
  feature: 'notifications',
  schema: z.object({ day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }),
  maxAttempts: 3,
  handler: async () => runDailyDigest(new Date()),
});

export const digestSchedule = defineSchedule({
  job: dailyDigestJob,
  cron: DIGEST_CRON,
  timeZone: DIGEST_TIME_ZONE,
  payload: (firesAt) => ({ day: toDateKey(firesAt, DIGEST_TIME_ZONE) }),
});

/** Background jobs of this module (defineJob). Aggregated in src/features/jobs.ts. */
export const jobs: readonly JobDefinition[] = [dailyDigestJob];

/** Recurring jobs of this module (defineSchedule). Aggregated in src/features/jobs.ts. */
export const schedules: readonly ScheduleDefinition[] = [digestSchedule];
