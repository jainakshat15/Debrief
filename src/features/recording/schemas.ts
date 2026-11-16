import { z } from 'zod';
import { zHttpUrl, zId } from '@/lib/validation';

/** Zod schemas shared by recording forms and actions. */
export const sendBotSchema = z.object({
  classId: zId('cls'),
  meetingUrl: zHttpUrl,
});

export const classRefSchema = z.object({ classId: zId('cls') });

export const attachUploadSchema = z.object({
  classId: zId('cls'),
  fileId: zId('fil'),
});

/** Who and what a recorded class is about: batches, subject › chapter and the students expected in it. */
const recordedClassFields = {
  /** Optional: a blank title gets a plain default ("Recorded class · 16 Nov", or the file name for uploads). */
  title: z.string().trim().max(160).default(''),
  batchIds: z.array(zId('bat')).max(20).default([]),
  /** Students on top of the batches (or instead of them). */
  studentIds: z.array(zId()).max(500).default([]),
  /** Batch students who are not expected in this class. */
  excludedStudentIds: z.array(zId()).max(500).default([]),
  subjectId: zId().nullable().optional(),
  chapterId: zId().nullable().optional(),
};

/** Ad-hoc "Record by link": a class is created for a meeting that is happening now. */
export const recordAdHocSchema = z.object({
  meetingUrl: zHttpUrl,
  ...recordedClassFields,
});
export type RecordAdHocInput = z.input<typeof recordAdHocSchema>;

/** "Upload a recording" from the classes page: a new class is created for the uploaded file. */
export const uploadNewClassSchema = z.object({
  fileId: zId('fil'),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick the date of the class.'),
  ...recordedClassFields,
});
export type UploadNewClassInput = z.input<typeof uploadNewClassSchema>;
