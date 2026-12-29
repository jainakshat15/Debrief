import 'server-only';
import { createRecordedClass } from '@/features/scheduling';
import type { TeacherContext } from '@/lib/context';
import { formatDate, fromZonedDateTime, toDateKey } from '@/lib/dates';
import { AppError, validation } from '@/lib/errors';
import { requireFeature } from '@/lib/features/engine';
import { botUnavailable, isSupportedMeetingUrl, recallEnabled } from '@/lib/recall';
import { track } from '@/lib/usage';
import {
  recordAdHocSchema,
  uploadNewClassSchema,
  type RecordAdHocInput,
  type UploadNewClassInput,
} from '../schemas';
import { sendBotNow } from './bot';
import { loadTeacherClass } from './classes';
import { assertUploadableFile, attachUpload } from './upload';

const LINK_ERROR = 'Use a Zoom, Google Meet, Microsoft Teams or Webex meeting link.';

/**
 * "Record by link" for a meeting that is happening now: creates a class for it (through scheduling's
 * `createRecordedClass`, flagged `recordingSource = 'link'`) and sends the bot right away.
 */
export async function recordAdHoc(ctx: TeacherContext, raw: RecordAdHocInput) {
  requireFeature(ctx, 'recording');
  if (!recallEnabled()) throw botUnavailable();
  const input = recordAdHocSchema.parse(raw);
  if (!isSupportedMeetingUrl(input.meetingUrl)) {
    throw new AppError('VALIDATION', { message: LINK_ERROR, fieldErrors: { meetingUrl: [LINK_ERROR] } });
  }
  const now = new Date();
  const cls = await createRecordedClass(ctx, {
    title: input.title || `Recorded class · ${formatDate(now, { timeZone: ctx.timeZone })}`,
    batchIds: input.batchIds,
    studentIds: input.studentIds,
    excludedStudentIds: input.excludedStudentIds,
    subjectId: input.subjectId,
    chapterId: input.chapterId,
    startsAt: now,
    durationMin: 60,
    meetingUrl: input.meetingUrl,
    recordingSource: 'link',
  });
  await sendBotNow(cls, input.meetingUrl);
  await track(ctx, 'recording.record_by_link', { classId: cls.id });
  return { classId: cls.id };
}

function titleFromFilename(filename: string) {
  const base = filename.replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[_-]+/g, ' ').trim();
  return base.slice(0, 160) || 'Uploaded class';
}

/**
 * "Upload a recording" from the classes page: the file is already uploaded (presigned PUT); this creates the class
 * (batches, subject › chapter, students) and attaches the file, which starts transcription.
 */
export async function uploadNewClass(ctx: TeacherContext, raw: UploadNewClassInput) {
  requireFeature(ctx, 'recording');
  const input = uploadNewClassSchema.parse(raw);
  const today = toDateKey(new Date(), ctx.timeZone);
  if (input.date > today) throw validation({ date: ['The class date can’t be in the future.'] });
  // Check the file before creating anything, so a bad file leaves no empty class behind.
  const file = await assertUploadableFile(ctx, input.fileId);
  const startsAt = input.date === today ? new Date() : fromZonedDateTime(input.date, '12:00', ctx.timeZone);
  const cls = await createRecordedClass(ctx, {
    title: input.title || titleFromFilename(file.filename),
    batchIds: input.batchIds,
    studentIds: input.studentIds,
    excludedStudentIds: input.excludedStudentIds,
    subjectId: input.subjectId,
    chapterId: input.chapterId,
    startsAt,
    durationMin: 60,
    recordingSource: 'upload',
  });
  await attachUpload(ctx, { classId: cls.id, fileId: file.id });
  return { classId: cls.id };
}

/** "Send the bot now" (or "Try again") for an existing class. */
export async function sendBotToClass(ctx: TeacherContext, input: { classId: string; meetingUrl: string }) {
  requireFeature(ctx, 'recording');
  const cls = await loadTeacherClass(ctx, input.classId);
  const rec = await sendBotNow(cls, input.meetingUrl);
  await track(ctx, 'recording.bot_sent', { classId: cls.id });
  return { recordingId: rec.id };
}
