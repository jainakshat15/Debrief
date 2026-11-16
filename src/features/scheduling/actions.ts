'use server';

import { refresh as refreshRouter } from 'next/cache';
import { defineAction } from '@/lib/actions';
import {
  cancelClassSchema,
  clashCheckSchema,
  createClassSchema,
  inviteMoreSchema,
  rescheduleClassSchema,
  rsvpSchema,
  startClassNowSchema,
  updateClassSchema,
} from './schemas';
import {
  cancelClass,
  checkClashes,
  createClass,
  inviteMore,
  rescheduleClass,
  respondToInvite,
  startClassNow,
  updateClass,
} from './server/service';

/** Server actions of `scheduling`. Every one is gated by the feature (teacher: effective; student: re-checked per class). */

function refresh() {
  refreshRouter();
}

export const scheduleClassAction = defineAction({
  name: 'scheduling.createClass',
  feature: 'scheduling',
  auth: 'teacher',
  input: createClassSchema,
  handler: async (input, ctx) => {
    const result = await createClass(ctx, input);
    refresh();
    return result;
  },
});

export const checkClashesAction = defineAction({
  name: 'scheduling.checkClashes',
  feature: 'scheduling',
  auth: 'teacher',
  input: clashCheckSchema,
  handler: async (input, ctx) => {
    const checks = await checkClashes(ctx, input);
    return checks.map((c) => ({ date: c.date, startsAt: c.startsAt.toISOString(), clashes: c.clashes }));
  },
});

export const updateClassAction = defineAction({
  name: 'scheduling.updateClass',
  feature: 'scheduling',
  auth: 'teacher',
  input: updateClassSchema,
  handler: async (input, ctx) => {
    const result = await updateClass(ctx, input);
    refresh();
    return result;
  },
});

export const rescheduleClassAction = defineAction({
  name: 'scheduling.rescheduleClass',
  feature: 'scheduling',
  auth: 'teacher',
  input: rescheduleClassSchema,
  handler: async (input, ctx) => {
    const result = await rescheduleClass(ctx, input);
    refresh();
    return { classId: result.classId, startsAt: result.startsAt.toISOString() };
  },
});

export const cancelClassAction = defineAction({
  name: 'scheduling.cancelClass',
  feature: 'scheduling',
  auth: 'teacher',
  input: cancelClassSchema,
  handler: async (input, ctx) => {
    const result = await cancelClass(ctx, input);
    refresh();
    return result;
  },
});

export const inviteMoreAction = defineAction({
  name: 'scheduling.inviteMore',
  feature: 'scheduling',
  auth: 'teacher',
  input: inviteMoreSchema,
  handler: async (input, ctx) => {
    const result = await inviteMore(ctx, input);
    refresh();
    return result;
  },
});

export const rsvpAction = defineAction({
  name: 'scheduling.rsvp',
  feature: 'scheduling',
  auth: 'student',
  input: rsvpSchema,
  handler: async (input, ctx) => {
    const result = await respondToInvite(ctx, input);
    refresh();
    return result;
  },
});

export const startClassNowAction = defineAction({
  name: 'scheduling.startNow',
  feature: 'scheduling',
  auth: 'teacher',
  input: startClassNowSchema,
  handler: async (input, ctx) => {
    const result = await startClassNow(ctx, input);
    refresh();
    return result;
  },
});
