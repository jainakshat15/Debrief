'use server';

import { defineAction } from '@/lib/actions';
import { classRefSchema, confirmParticipantSchema, setNoteSchema, setStatusSchema } from './schemas';
import {
  confirmParticipant,
  exportAttendanceCsv,
  markAllPresent,
  notifyAbsentStudents,
  recomputeForTeacher,
  setAttendanceNote,
  setAttendanceStatus,
  undoMyChanges,
} from './server/service';

export const setAttendanceStatusAction = defineAction({
  name: 'attendance.setStatus',
  auth: 'teacher',
  feature: 'attendance',
  input: setStatusSchema,
  handler: async (input, ctx) => setAttendanceStatus(ctx, input),
});

export const setAttendanceNoteAction = defineAction({
  name: 'attendance.setNote',
  auth: 'teacher',
  feature: 'attendance',
  input: setNoteSchema,
  handler: async (input, ctx) => setAttendanceNote(ctx, input),
});

export const markAllPresentAction = defineAction({
  name: 'attendance.markAllPresent',
  auth: 'teacher',
  feature: 'attendance',
  input: classRefSchema,
  handler: async ({ classId }, ctx) => markAllPresent(ctx, classId),
});

export const undoAttendanceChangesAction = defineAction({
  name: 'attendance.undoMyChanges',
  auth: 'teacher',
  feature: 'attendance',
  input: classRefSchema,
  handler: async ({ classId }, ctx) => undoMyChanges(ctx, classId),
});

export const confirmParticipantAction = defineAction({
  name: 'attendance.confirmParticipant',
  auth: 'teacher',
  feature: 'attendance',
  input: confirmParticipantSchema,
  handler: async (input, ctx) => confirmParticipant(ctx, input),
});

export const recomputeAttendanceAction = defineAction({
  name: 'attendance.recompute',
  auth: 'teacher',
  feature: 'attendance',
  input: classRefSchema,
  handler: async ({ classId }, ctx) => recomputeForTeacher(ctx, classId),
});

export const exportAttendanceAction = defineAction({
  name: 'attendance.exportCsv',
  auth: 'teacher',
  feature: 'attendance',
  input: classRefSchema,
  handler: async ({ classId }, ctx) => exportAttendanceCsv(ctx, classId),
});

export const notifyAbsentAction = defineAction({
  name: 'attendance.notifyAbsent',
  auth: 'teacher',
  feature: 'attendance',
  input: classRefSchema,
  handler: async ({ classId }, ctx) => notifyAbsentStudents(ctx, classId),
});
