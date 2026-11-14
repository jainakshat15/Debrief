import 'server-only';
import { z } from 'zod';
import { getTeacherContextForJob } from '@/lib/context';
import { isAppError } from '@/lib/errors';
import { defineJob, type JobDefinition } from '@/lib/jobs';
import { zId } from '@/lib/validation';
import { GENERATABLE_TYPES } from './schemas';
import { runGeneration, startGeneration } from './server/generate';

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

/** How many items each type gets when created straight from a class review. */
const FROM_CLASS_COUNT: Record<(typeof GENERATABLE_TYPES)[number], number> = {
  quiz: 8,
  notes: 1,
  flashcards: 12,
  practice: 6,
  cheatsheet: 1,
  case_study: 1,
};

/**
 * "Content to create now" from the summaries quick review: one AI draft per chosen type, written from the class.
 * Queued by summaries after the summary is saved. Runs as the class's teacher (their tier, features and budget);
 * a type whose feature is off (e.g. quiz without `quizzes`) is skipped, not failed.
 */
export const generateFromClassJob = defineJob({
  name: 'ai_content.generate-from-class',
  feature: 'ai_content',
  schema: z.object({
    classId: zId('cls'),
    types: z.array(z.string()).max(10),
    difficulty: z.enum(['easy', 'medium', 'hard', 'mixed']).nullable().optional(),
  }),
  maxAttempts: 3,
  handler: async ({ classId, types, difficulty }, job) => {
    if (!job.teacherId || !job.orgId) return { outcome: 'skipped' as const, reason: 'no owner' };
    const ctx = await getTeacherContextForJob(job.teacherId, job.orgId);
    const wanted = GENERATABLE_TYPES.filter((t) => types.includes(t));
    const created: string[] = [];
    const skipped: string[] = [];
    for (const type of wanted) {
      try {
        const { itemId } = await startGeneration(ctx, {
          type,
          source: 'class',
          classId,
          count: FROM_CLASS_COUNT[type],
          difficulty: difficulty ?? 'mixed',
          questionKinds: type === 'quiz' ? ['single', 'multi', 'true_false'] : ['single'],
        });
        created.push(itemId);
      } catch (error) {
        if (isAppError(error) && error.code === 'FEATURE_DISABLED') {
          skipped.push(type);
          continue;
        }
        throw error;
      }
    }
    job.log.info({ classId, created: created.length, skipped }, 'ai_content: drafts queued from class review');
    return { outcome: created.length ? ('done' as const) : ('skipped' as const), created, skipped };
  },
});

/** Background jobs of this module (defineJob). Aggregated in src/features/jobs.ts. */
export const jobs: readonly JobDefinition[] = [generateJob, generateFromClassJob];
