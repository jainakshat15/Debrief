import 'server-only';
import { z } from 'zod';
import { defineJob, type JobDefinition } from '@/lib/jobs';
import { zId } from '@/lib/validation';
import { detectTopics, generateSummary, type GenerateSection } from './server/generate';

/** After processing: the AI's topic list for the quick review ("Check AI's list"). */
export const detectTopicsJob = defineJob({
  name: 'summaries.detect-topics',
  feature: 'summaries',
  schema: z.object({ classId: zId('cls') }),
  maxAttempts: 4,
  timeoutMs: 10 * 60_000,
  handler: async ({ classId }) => detectTopics(classId),
});

/**
 * "Write summary and content" / regenerate a section. Deliberately declares no `feature`: the runner would skip the job
 * and leave the summary "being written" for good (AI turned off while the job waited). `generateSummary` checks it.
 */
export const generateSummaryJob = defineJob({
  name: 'summaries.generate',
  schema: z.object({
    classId: zId('cls'),
    section: z.union([z.literal('all'), z.literal('tldr'), zId('ctp')]).default('all'),
    requestedBy: zId('usr').nullable().default(null),
  }),
  maxAttempts: 3,
  timeoutMs: 15 * 60_000,
  backoff: { baseMs: 30_000, maxMs: 5 * 60_000 },
  handler: async ({ classId, section, requestedBy }) => generateSummary(classId, section as GenerateSection, requestedBy),
});

export const jobs: readonly JobDefinition[] = [detectTopicsJob, generateSummaryJob];
