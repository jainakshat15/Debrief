'use server';

import { z } from 'zod';
import { defineAction } from '@/lib/actions';
import { track } from '@/lib/usage';
import { zId } from '@/lib/validation';
import { leaveBatch } from './server/home';
import { markSummaryRead, setTodoDone } from './server/todos';

/** Student leaves one of their batches (from the "Your batches" block on /learn). */
export const leaveBatchAction = defineAction({
  name: 'student_portal.leaveBatch',
  auth: 'student',
  feature: 'student_portal',
  input: z.object({ batchId: zId('bat') }),
  handler: async ({ batchId }, ctx) => {
    const res = await leaveBatch(ctx, batchId);
    await track(ctx, 'student_portal.left_batch', { batchId });
    return res;
  },
});

/** Student ticks a class to-do off (or back on) — from "Due next" or the class Overview. */
export const setTodoDoneAction = defineAction({
  name: 'student_portal.setTodoDone',
  auth: 'student',
  feature: 'student_portal',
  input: z.object({ id: zId('act'), done: z.boolean() }),
  handler: async (input, ctx) => {
    const res = await setTodoDone(ctx, input);
    await track(
      ctx,
      input.done ? 'student_portal.todo_done' : 'student_portal.todo_undone',
      { classId: res.classId },
      { orgId: res.orgId, teacherId: res.teacherId },
    );
    return { id: res.id, done: res.done };
  },
});

/** Student marks a class summary as read (counts toward "n of m done in this class"). */
export const markSummaryReadAction = defineAction({
  name: 'student_portal.markSummaryRead',
  auth: 'student',
  feature: 'student_portal',
  input: z.object({ classId: zId('cls') }),
  handler: async ({ classId }, ctx) => {
    const res = await markSummaryRead(ctx, classId);
    await track(ctx, 'student_portal.summary_read', { classId }, { orgId: res.orgId, teacherId: res.teacherId });
    return { classId };
  },
});
