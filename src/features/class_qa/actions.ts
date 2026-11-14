'use server';

import { defineAction } from '@/lib/actions';
import { answerSchema, askSchema, questionRefSchema, visibilitySchema } from './schemas';
import { answerQuestion, askQuestion, resolveQuestion, setQuestionVisibility, suggestAnswer } from './server/service';

/** Student: ask about a moment (per-resource feature check inside: the class's teacher must have class_qa on). */
export const askQuestionAction = defineAction({
  name: 'class_qa.ask',
  auth: 'student',
  feature: 'class_qa',
  input: askSchema,
  handler: async (input, ctx) => askQuestion(ctx, input),
});

export const answerQuestionAction = defineAction({
  name: 'class_qa.answer',
  auth: 'teacher',
  feature: 'class_qa',
  input: answerSchema,
  handler: async (input, ctx) => answerQuestion(ctx, input),
});

export const suggestAnswerAction = defineAction({
  name: 'class_qa.suggestAnswer',
  auth: 'teacher',
  feature: 'class_qa',
  input: questionRefSchema,
  handler: async ({ questionId }, ctx) => suggestAnswer(ctx, questionId),
});

export const setVisibilityAction = defineAction({
  name: 'class_qa.setVisibility',
  auth: 'teacher',
  feature: 'class_qa',
  input: visibilitySchema,
  handler: async (input, ctx) => setQuestionVisibility(ctx, input),
});

export const resolveQuestionAction = defineAction({
  name: 'class_qa.resolve',
  auth: 'teacher',
  feature: 'class_qa',
  input: questionRefSchema,
  handler: async ({ questionId }, ctx) => resolveQuestion(ctx, questionId),
});
