import 'server-only';
import { z } from 'zod';
import { defineJob, type JobDefinition } from '@/lib/jobs';
import { zId } from '@/lib/validation';
import { runGeneration } from './server/generate';

/**
 * Writes AI content into a draft item. Re-checks `ai_content` for the owning teacher (a job for a disabled feature
 * completes as skipped). Failures are stored on the item, so the job itself only retries on crashes.
 */
export const generateJob = defineJob({
  name: 'ai_content.generate',
  feature: 'ai_content',
  schema: z.object({ itemId: zId('cnt') }),
  maxAttempts: 2,
  timeoutMs: 4 * 60_000,
  handler: async ({ itemId }, ctx) => ({ outcome: await runGeneration(itemId, ctx.signal) }),
});

/** Background jobs of this module (defineJob). Aggregated in src/features/jobs.ts. */
export const jobs: readonly JobDefinition[] = [generateJob];
