'use server';

import { defineAction } from '@/lib/actions';
import {
  advanceSchema,
  attemptIdSchema,
  gradeAnswerSchema,
  quizItemSchema,
  saveAnswerSchema,
  saveQuizSchema,
} from './schemas';
import {
  advanceQuestion,
  getAttemptView,
  saveAnswer,
  startAttempt,
  submitAttempt,
} from './server/attempts';
import { saveQuiz } from './server/builder';
import { gradeQuizAnswer } from './server/grading';
import { closeQuiz, reopenQuiz } from './server/results';

// ---------------------------------------------------------------- teacher

export const saveQuizAction = defineAction({
  name: 'quizzes.save',
  auth: 'teacher',
  feature: 'quizzes',
  input: saveQuizSchema,
  handler: (input, ctx) => saveQuiz(ctx, input),
});

export const closeQuizAction = defineAction({
  name: 'quizzes.close',
  auth: 'teacher',
  feature: 'quizzes',
  input: quizItemSchema,
  handler: (input, ctx) => closeQuiz(ctx, input.itemId),
});

export const reopenQuizAction = defineAction({
  name: 'quizzes.reopen',
  auth: 'teacher',
  feature: 'quizzes',
  input: quizItemSchema,
  handler: async (input, ctx) => {
    await reopenQuiz(ctx, input.itemId);
    return { itemId: input.itemId };
  },
});

export const gradeAnswerAction = defineAction({
  name: 'quizzes.gradeAnswer',
  auth: 'teacher',
  feature: 'quizzes',
  input: gradeAnswerSchema,
  handler: (input, ctx) => gradeQuizAnswer(ctx, input),
});

// ---------------------------------------------------------------- student

export const startAttemptAction = defineAction({
  name: 'quizzes.startAttempt',
  auth: 'student',
  feature: 'quizzes',
  input: quizItemSchema,
  handler: (input, ctx) => startAttempt(ctx, input.itemId),
});

export const attemptViewAction = defineAction({
  name: 'quizzes.attemptView',
  auth: 'student',
  feature: 'quizzes',
  input: attemptIdSchema,
  handler: (input, ctx) => getAttemptView(ctx, input.attemptId),
});

export const saveAnswerAction = defineAction({
  name: 'quizzes.saveAnswer',
  auth: 'student',
  feature: 'quizzes',
  input: saveAnswerSchema,
  handler: (input, ctx) => saveAnswer(ctx, input),
});

export const advanceQuestionAction = defineAction({
  name: 'quizzes.advance',
  auth: 'student',
  feature: 'quizzes',
  input: advanceSchema,
  handler: (input, ctx) => advanceQuestion(ctx, input),
});

export const submitAttemptAction = defineAction({
  name: 'quizzes.submit',
  auth: 'student',
  feature: 'quizzes',
  input: attemptIdSchema,
  handler: (input, ctx) => submitAttempt(ctx, input.attemptId),
});
