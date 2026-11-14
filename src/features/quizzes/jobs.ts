import 'server-only';
import { z } from 'zod';
import { defineJob, type JobDefinition } from '@/lib/jobs';
import { zId } from '@/lib/validation';
import { autoSubmitIfExpired } from './server/attempts';

/**
 * Submits a timed attempt when its time runs out, even if the student closed the tab. Scheduled at the deadline plus
 * the grace period when the attempt starts (dedupe key per attempt). Reads also expire attempts lazily, so a late or
 * skipped job never lets an answer in after time.
 */
export const autoSubmitJob = defineJob({
  name: 'quizzes.auto_submit',
  feature: 'quizzes',
  schema: z.object({ attemptId: zId('qat') }),
  maxAttempts: 5,
  timeoutMs: 60_000,
  handler: async ({ attemptId }) => ({ outcome: await autoSubmitIfExpired(attemptId) }),
});

/** Background jobs of this module (defineJob). Aggregated in src/features/jobs.ts. */
export const jobs: readonly JobDefinition[] = [autoSubmitJob];
