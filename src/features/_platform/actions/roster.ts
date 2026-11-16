'use server';

import { z } from 'zod';
import { defineAction } from '@/lib/actions';
import { zEmail, zId, zOptionalText, zText } from '@/lib/validation';
import { addStudent, addStudentsToBatch, inviteStudent, removeStudentsFromBatch } from '../server/roster';

const studentIds = z.array(zId('stu')).min(1, 'Pick at least one student').max(500, 'Up to 500 students at a time');

export const addStudentAction = defineAction({
  name: '_platform.addStudent',
  auth: 'teacher',
  input: z.object({
    name: zText(120, 'Full name'),
    email: zEmail,
    phone: zOptionalText(30),
    batchIds: z.array(zId('bat')).max(20).default([]),
    sendInvite: z.boolean().default(true),
  }),
  handler: async (input, ctx) => addStudent(ctx, input),
});

export const addToBatchAction = defineAction({
  name: '_platform.addToBatch',
  auth: 'teacher',
  input: z.object({ batchId: zId('bat'), studentIds }),
  handler: async ({ batchId, studentIds: ids }, ctx) => addStudentsToBatch(ctx, batchId, ids),
});

export const removeFromBatchAction = defineAction({
  name: '_platform.removeFromBatch',
  auth: 'teacher',
  input: z.object({ batchId: zId('bat'), studentIds }),
  handler: async ({ batchId, studentIds: ids }, ctx) => removeStudentsFromBatch(ctx, batchId, ids),
});

export const inviteStudentAction = defineAction({
  name: '_platform.inviteStudent',
  auth: 'teacher',
  input: z.object({ studentId: zId('stu') }),
  handler: async ({ studentId }, ctx) => inviteStudent(ctx, studentId),
});
