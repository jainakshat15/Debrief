'use server';

import { enqueue } from '@/lib/jobs';
import { defineAction } from '@/lib/actions';
import { recordAdHoc, sendBotToClass, uploadNewClass } from './server/adhoc';
import { stopBot } from './server/bot';
import { loadTeacherClass } from './server/classes';
import { attachUpload } from './server/upload';
import {
  attachUploadSchema,
  classRefSchema,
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
