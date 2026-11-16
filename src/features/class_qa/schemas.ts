import { z } from 'zod';
import { zId } from '@/lib/validation';

export const askSchema = z.object({
  classId: zId('cls'),
  atSec: z.number().min(0).max(24 * 3600).nullable(),
  text: z.string().trim().min(1, 'Write your question first.').max(2000, 'Keep it under 2000 characters.'),
  classTopicId: zId('ctp').nullable().optional(),
});

export const answerSchema = z.object({
  questionId: zId('cq'),
  body: z.string().trim().min(1, 'Write an answer first.').max(4000),
  makePublic: z.boolean().default(false),
});

export const questionRefSchema = z.object({ questionId: zId('cq') });

export const commentAsSchema = z.enum(['teacher', 'student']);

export const addCommentSchema = z.object({
  as: commentAsSchema,
  classId: zId('cls'),
  segmentId: zId('seg'),
  body: z.string().trim().min(1, 'Write a comment first.').max(2000, 'Keep it under 2000 characters.'),
});

export const deleteCommentSchema = z.object({
  as: commentAsSchema,
  commentId: z.string().trim().regex(/^tcm_[0-9a-z]{26}$/, 'Invalid id'),
});

export const visibilitySchema = z.object({ questionId: zId('cq'), isPublic: z.boolean() });
