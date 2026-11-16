'use server';

import { z } from 'zod';
import { defineAction } from '@/lib/actions';
import { zId } from '@/lib/validation';
import {
  draftAssignmentSchema,
  draftQuestionsSchema,
  refineSchema,
  regenerateQuestionSchema,
  startGenerationSchema,
} from './schemas';
import { draftAssignment } from './server/draft-assignment';
import {
  draftQuizQuestions,
  getGenerationStatus,
  refineItem,
  regenerateQuestion,
  retryGeneration,
  startGeneration,
} from './server/generate';

const itemOnly = z.object({ itemId: zId('cnt') });

export const startGenerationAction = defineAction({
  name: 'ai_content.start',
  auth: 'teacher',
  feature: 'ai_content',
  input: startGenerationSchema,
  handler: (input, ctx) => startGeneration(ctx, input),
});

export const retryGenerationAction = defineAction({
  name: 'ai_content.retry',
  auth: 'teacher',
  feature: 'ai_content',
  input: itemOnly,
  handler: async (input, ctx) => {
    await retryGeneration(ctx, input.itemId);
    return { itemId: input.itemId };
  },
});

export const generationStatusAction = defineAction({
  name: 'ai_content.status',
  auth: 'teacher',
  feature: 'ai_content',
  input: itemOnly,
  handler: (input, ctx) => getGenerationStatus(ctx, input.itemId),
});

export const draftQuestionsAction = defineAction({
  name: 'ai_content.draftQuestions',
  auth: 'teacher',
  feature: 'ai_content',
  input: draftQuestionsSchema,
  handler: (input, ctx) => draftQuizQuestions(ctx, input),
});

export const regenerateQuestionAction = defineAction({
  name: 'ai_content.regenerateQuestion',
  auth: 'teacher',
  feature: 'ai_content',
  input: regenerateQuestionSchema,
  handler: (input, ctx) => regenerateQuestion(ctx, input),
});

/** "Draft with AI" in the assignment form: returns a draft (nothing saved). */
export const draftAssignmentAction = defineAction({
  name: 'ai_content.draftAssignment',
  auth: 'teacher',
  feature: 'ai_content',
  input: draftAssignmentSchema,
  handler: (input, ctx) => draftAssignment(ctx, input),
});

export const refineAction = defineAction({
  name: 'ai_content.refine',
  auth: 'teacher',
  feature: 'ai_content',
  input: refineSchema,
  handler: (input, ctx) => refineItem(ctx, input),
});
