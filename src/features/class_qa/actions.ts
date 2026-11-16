'use server';

import { defineAction } from '@/lib/actions';
import { addCommentSchema, answerSchema, askSchema, deleteCommentSchema, questionRefSchema, visibilitySchema } from './schemas';
import { addStudentComment, addTeacherComment, deleteComment } from './server/comments';
import { answerQuestion, askQuestion, resolveQuestion, setQuestionVisibility, suggestAnswer } from './server/service';

/**
 * Comments on a transcript line, one action per side (the thread UI picks by `as`). Teacher actions check class_qa in
 * the active workspace; student actions re-check the class's teacher (student side) and the student's access.
 */
export const addTeacherCommentAction = defineAction({
  name: 'class_qa.comment',
  auth: 'teacher',
  feature: 'class_qa',
  input: addCommentSchema,
  handler: async (input, ctx) => addTeacherComment(ctx, input),
});

export const addStudentCommentAction = defineAction({
  name: 'class_qa.studentComment',
  auth: 'student',
  feature: 'class_qa',
  input: addCommentSchema,
  handler: async (input, ctx) => addStudentComment(ctx, input),
});

export const deleteTeacherCommentAction = defineAction({
  name: 'class_qa.deleteComment',
  auth: 'teacher',
  feature: 'class_qa',
  input: deleteCommentSchema,
  handler: async ({ commentId }, ctx) => deleteComment(ctx, commentId),
});

export const deleteStudentCommentAction = defineAction({
  name: 'class_qa.deleteStudentComment',
  auth: 'student',
  feature: 'class_qa',
  input: deleteCommentSchema,
  handler: async ({ commentId }, ctx) => deleteComment(ctx, commentId),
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
