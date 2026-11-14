import 'server-only';
import { z } from 'zod';
import { defineJob, type JobDefinition } from '@/lib/jobs';
import { zId } from '@/lib/validation';
import { runGeneration } from './server/generate';

/**
 * Writes AI content into a draft item. Failures are stored on the item, so the job itself only retries on crashes.
 *
 * Deliberately declares no `feature`: the runner would complete the job as `skipped` without calling the handler,
 * leaving the draft "queued" forever. `runGeneration` re-checks `ai_content` (and `quizzes` for a quiz) for the
 * owning teacher itself and marks the draft `skipped` when it is off.
 */
export const generateJob = defineJob({
  name: 'ai_content.generate',
  schema: z.object({ itemId: zId('cnt') }),
  maxAttempts: 2,
  timeoutMs: 4 * 60_000,
  handler: async ({ itemId }, ctx) => ({ outcome: await runGeneration(itemId, ctx.signal) }),
});

/** Background jobs of this module (defineJob). Aggregated in src/features/jobs.ts. */
export const jobs: readonly JobDefinition[] = [generateJob];
