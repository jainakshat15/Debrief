'use server';

import { z } from 'zod';
import { enqueue } from '@/lib/jobs';
import { defineAction } from '@/lib/actions';
import { botUnavailable, recallEnabled } from '@/lib/recall';
import { recordAdHoc, sendBotToClass, uploadNewClass } from './server/adhoc';
import { stopBot } from './server/bot';
import { loadTeacherClass } from './server/classes';
import { attachUpload } from './server/upload';
import { disconnectDrive, foldersOf, newFolder, chooseFolder } from './server/drive';
import { shareRecording } from './server/extension';
import {
  attachUploadSchema,
  chooseFolderSchema,
  classRefSchema,
  newFolderSchema,
  shareRecordingSchema,
  recordAdHocSchema,
  sendBotSchema,
  uploadNewClassSchema,
} from './schemas';

/** "Send the bot now" / "Try again" for a class. */
export const sendBotNowAction = defineAction({
  name: 'recording.sendBotNow',
  auth: 'teacher',
  feature: 'recording',
  input: sendBotSchema,
  handler: async (input, ctx) => sendBotToClass(ctx, input),
});

/** Let students watch the recording of a class without a summary, or take it back. */
export const shareRecordingAction = defineAction({
  name: 'recording.share',
  auth: 'teacher',
  feature: 'recording',
  input: shareRecordingSchema,
  handler: async (input, ctx) => shareRecording(ctx, input),
});

/** Google Drive folders Debrief may save recordings to. */
export const listDriveFoldersAction = defineAction({
  name: 'recording.driveFolders',
  auth: 'teacher',
  feature: 'recording',
  input: z.void(),
  handler: async (_input, ctx) => foldersOf(ctx.userId),
});

export const newDriveFolderAction = defineAction({
  name: 'recording.newDriveFolder',
  auth: 'teacher',
  feature: 'recording',
  input: newFolderSchema,
  handler: async (input, ctx) => newFolder(ctx.userId, input.name),
});

export const chooseDriveFolderAction = defineAction({
  name: 'recording.chooseDriveFolder',
  auth: 'teacher',
  feature: 'recording',
  input: chooseFolderSchema,
  handler: async (input, ctx) => chooseFolder(ctx.userId, input.folderId),
});

export const disconnectDriveAction = defineAction({
  name: 'recording.disconnectDrive',
  auth: 'teacher',
  feature: 'recording',
  input: z.void(),
  handler: async (_input, ctx) => {
    await disconnectDrive(ctx.userId);
    return { ok: true };
  },
});

/** Ask the bot to leave; the recording is processed straight away. */
export const stopBotAction = defineAction({
  name: 'recording.stopBot',
  auth: 'teacher',
  feature: 'recording',
  input: classRefSchema,
  handler: async ({ classId }, ctx) => {
    const cls = await loadTeacherClass(ctx, classId);
    await stopBot(cls);
    return { ok: true };
  },
});

/** Re-checks the class's scheduled bot against its time and link (after an edit). */
export const resyncBotAction = defineAction({
  name: 'recording.resyncBot',
  auth: 'teacher',
  feature: 'recording',
  input: classRefSchema,
  handler: async ({ classId }, ctx) => {
    const cls = await loadTeacherClass(ctx, classId);
    if (!recallEnabled()) throw botUnavailable();
    await enqueue('recording.schedule-bot', { classId: cls.id }, { orgId: cls.orgId, teacherId: cls.teacherId });
    return { queued: true };
  },
});

export const attachUploadAction = defineAction({
  name: 'recording.attachUpload',
  auth: 'teacher',
  feature: 'recording',
  input: attachUploadSchema,
  handler: async (input, ctx) => attachUpload(ctx, input),
});

export const recordAdHocAction = defineAction({
  name: 'recording.recordByLink',
  auth: 'teacher',
  feature: 'recording',
  input: recordAdHocSchema,
  handler: async (input, ctx) => recordAdHoc(ctx, input),
});

/** "Upload a recording" from the classes page: creates the class for an uploaded file and starts transcription. */
export const uploadNewClassAction = defineAction({
  name: 'recording.uploadNewClass',
  auth: 'teacher',
  feature: 'recording',
  input: uploadNewClassSchema,
  handler: async (input, ctx) => uploadNewClass(ctx, input),
});
