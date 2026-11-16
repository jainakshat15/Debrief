'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { defineAction } from '@/lib/actions';
import {
  assignmentIdInput,
  bulkGradeInput,
  extendDeadlineInput,
  gradeInput,
  regradeInput,
  remindInput,
  returnInput,
  saveAssignmentInput,
  submitWorkInput,
  uploadRequestInput,
} from './schemas';
import { bulkGrade, gradeSubmission, returnSubmission } from './server/grading';
import { markOpened, requestRegrade, requestSubmissionUpload, submitWork } from './server/student';
import {
  deleteAssignment,
  extendDeadline,
  remindStudents,
  requestAttachmentUpload,
  saveAssignment,
  setAssignmentOpen,
  shareAssignment,
} from './server/teacher';

/** Server actions of `assignments`. Every action is gated by the feature (teacher or student side). */

function refreshTeacher(assignmentId?: string) {
  revalidatePath('/teach', 'layout');
  if (assignmentId) revalidatePath(`/teach/assignments/${assignmentId}`);
}

export const saveAssignmentAction = defineAction({
  name: 'assignments.save',
  feature: 'assignments',
  auth: 'teacher',
  input: saveAssignmentInput,
  handler: async (input, ctx) => {
    const result = await saveAssignment(ctx, input);
    refreshTeacher(result.id);
    return result;
  },
});

export const shareAssignmentAction = defineAction({
  name: 'assignments.share',
  feature: 'assignments',
  auth: 'teacher',
  input: assignmentIdInput,
  handler: async ({ assignmentId }, ctx) => {
    const result = await shareAssignment(ctx, assignmentId);
    refreshTeacher(assignmentId);
    return result;
  },
});

export const setAssignmentOpenAction = defineAction({
  name: 'assignments.setOpen',
  feature: 'assignments',
  auth: 'teacher',
  input: assignmentIdInput.extend({ open: z.boolean() }),
  handler: async ({ assignmentId, open }, ctx) => {
    await setAssignmentOpen(ctx, assignmentId, open);
    refreshTeacher(assignmentId);
    return { open };
  },
});

export const deleteAssignmentAction = defineAction({
  name: 'assignments.delete',
  feature: 'assignments',
  auth: 'teacher',
  input: assignmentIdInput,
  handler: async ({ assignmentId }, ctx) => {
    await deleteAssignment(ctx, assignmentId);
    refreshTeacher();
    return { deleted: true };
  },
});

export const remindStudentsAction = defineAction({
  name: 'assignments.remind',
  feature: 'assignments',
  auth: 'teacher',
  input: remindInput,
  handler: async ({ assignmentId, studentIds }, ctx) => {
    const result = await remindStudents(ctx, assignmentId, studentIds);
    refreshTeacher(assignmentId);
    return result;
  },
});

export const extendDeadlineAction = defineAction({
  name: 'assignments.extend',
  feature: 'assignments',
  auth: 'teacher',
  input: extendDeadlineInput,
  handler: async (input, ctx) => {
    await extendDeadline(ctx, input);
    refreshTeacher(input.assignmentId);
    return { extended: input.dueAt !== null };
  },
});

export const requestAttachmentUploadAction = defineAction({
  name: 'assignments.attachmentUpload',
  feature: 'assignments',
  auth: 'teacher',
  input: uploadRequestInput,
  handler: async (input, ctx) => requestAttachmentUpload(ctx, input),
});

export const gradeSubmissionAction = defineAction({
  name: 'assignments.grade',
  feature: 'assignments',
  auth: 'teacher',
  input: gradeInput,
  handler: async (input, ctx) => {
    const result = await gradeSubmission(ctx, input);
    refreshTeacher();
    return result;
  },
});

export const bulkGradeAction = defineAction({
  name: 'assignments.bulkGrade',
  feature: 'assignments',
  auth: 'teacher',
  input: bulkGradeInput,
  handler: async (input, ctx) => {
    const result = await bulkGrade(ctx, input);
    refreshTeacher();
    return result;
  },
});

export const returnSubmissionAction = defineAction({
  name: 'assignments.return',
  feature: 'assignments',
  auth: 'teacher',
  input: returnInput,
  handler: async (input, ctx) => {
    await returnSubmission(ctx, input);
    refreshTeacher();
    return { returned: true };
  },
});

// ---------------------------------------------------------------- student

export const requestSubmissionUploadAction = defineAction({
  name: 'assignments.submissionUpload',
  feature: 'assignments',
  auth: 'student',
  input: uploadRequestInput.required({ assignmentId: true }),
  handler: async (input, ctx) => requestSubmissionUpload(ctx, input),
});

export const submitWorkAction = defineAction({
  name: 'assignments.submit',
  feature: 'assignments',
  auth: 'student',
  input: submitWorkInput,
  handler: async (input, ctx) => {
    const result = await submitWork(ctx, input);
    revalidatePath('/learn', 'layout');
    return result;
  },
});

export const markOpenedAction = defineAction({
  name: 'assignments.open',
  feature: 'assignments',
  auth: 'student',
  input: assignmentIdInput,
  handler: async ({ assignmentId }, ctx) => {
    await markOpened(ctx, assignmentId);
    return { opened: true };
  },
});

export const requestRegradeAction = defineAction({
  name: 'assignments.regrade',
  feature: 'assignments',
  auth: 'student',
  input: regradeInput,
  handler: async (input, ctx) => {
    await requestRegrade(ctx, input);
    revalidatePath('/learn', 'layout');
    return { requested: true };
  },
});
