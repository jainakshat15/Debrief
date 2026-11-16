'use server';

import { defineAction } from '@/lib/actions';
import { getStudentContext, getTeacherContext } from '@/lib/context';
import { addCommentSchema, answerSchema, askSchema, deleteCommentSchema, questionRefSchema, visibilitySchema } from './schemas';
import { addStudentComment, addTeacherComment, deleteComment } from './server/comments';
import { answerQuestion, askQuestion, resolveQuestion, setQuestionVisibility, suggestAnswer } from './server/service';

/**
 * Comment on a transcript line. The same thread UI runs in /teach and /learn, so it says which side (`as`); the
 * services re-check class_qa for the class's teacher (student side for students) and the student's access.
 */
export const addCommentAction = defineAction({
  name: 'class_qa.comment',
  auth: 'user',
  feature: 'class_qa',
  input: addCommentSchema,
  handler: async ({ as, ...input }) =>
    as === 'teacher' ? addTeacherComment(await getTeacherContext(), input) : addStudentComment(await getStudentContext(), input),
});

export const deleteCommentAction = defineAction({
  name: 'class_qa.deleteComment',
  auth: 'user',
  feature: 'class_qa',
  input: deleteCommentSchema,
  handler: async ({ as, commentId }) =>
    deleteComment(as === 'teacher' ? await getTeacherContext() : await getStudentContext(), commentId),
});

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
