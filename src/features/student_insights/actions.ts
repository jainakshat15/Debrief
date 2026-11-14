'use server';

import { revalidatePath } from 'next/cache';
import { defineAction, noInput } from '@/lib/actions';
import {
  addNoteInput,
  deleteNoteInput,
  dismissFlagInput,
  flagIdInput,
  thresholdsInput,
  updateNoteInput,
} from './schemas';
import { computeFlags } from './server/flags';
import {
  addNote,
  deleteNote,
  dismissFlag,
  reopenFlag,
  saveThresholds,
  scopeOf,
  updateNote,
} from './server/service';

/** Server actions of `student_insights` (teacher only — students can never reach notes or flags). */

function refresh() {
  revalidatePath('/teach', 'layout');
}

export const addNoteAction = defineAction({
  name: 'student_insights.addNote',
  feature: 'student_insights',
  auth: 'teacher',
  input: addNoteInput,
  handler: async (input, ctx) => {
    const result = await addNote(ctx, input);
    revalidatePath(`/teach/students/${input.studentId}`);
    return result;
  },
});

export const updateNoteAction = defineAction({
  name: 'student_insights.updateNote',
  feature: 'student_insights',
  auth: 'teacher',
  input: updateNoteInput,
  handler: async (input, ctx) => {
    await updateNote(ctx, input);
    refresh();
    return { updated: true };
  },
});

export const deleteNoteAction = defineAction({
  name: 'student_insights.deleteNote',
  feature: 'student_insights',
  auth: 'teacher',
  input: deleteNoteInput,
  handler: async ({ noteId }, ctx) => {
    await deleteNote(ctx, noteId);
    refresh();
    return { deleted: true };
  },
});

export const dismissFlagAction = defineAction({
  name: 'student_insights.dismissFlag',
  feature: 'student_insights',
  auth: 'teacher',
  input: dismissFlagInput,
  handler: async (input, ctx) => {
    await dismissFlag(ctx, input);
    refresh();
    return { dismissed: true };
  },
});

export const reopenFlagAction = defineAction({
  name: 'student_insights.reopenFlag',
  feature: 'student_insights',
  auth: 'teacher',
  input: flagIdInput,
  handler: async ({ flagId }, ctx) => {
    await reopenFlag(ctx, flagId);
    refresh();
    return { reopened: true };
  },
});

export const saveThresholdsAction = defineAction({
  name: 'student_insights.saveThresholds',
  feature: 'student_insights',
  auth: 'teacher',
  input: thresholdsInput,
  handler: async (input, ctx) => {
    await saveThresholds(ctx, input);
    const result = await computeFlags(scopeOf(ctx));
    refresh();
    return result;
  },
});

/** "Check again now": recomputes the flags straight away. */
export const recomputeFlagsAction = defineAction({
  name: 'student_insights.recompute',
  feature: 'student_insights',
  auth: 'teacher',
  input: noInput,
  handler: async (_input, ctx) => {
    const result = await computeFlags(scopeOf(ctx));
    refresh();
    return result;
  },
});
