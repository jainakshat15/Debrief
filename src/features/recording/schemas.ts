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

/** Meeting pages the class recorder works on; a link we don't know is dropped instead of refusing the recording. */
const meetingLink = z.string().max(2000).nullish().transform((v) => (v && /^https:\/\//.test(v) ? v : null));

const recorderFields = {
  /** Made by the recorder when recording starts; the same id on a retry. */
  clientId: z.uuid(),
  title: z.string().trim().max(160).default(''),
  classId: zId('cls').nullish(),
  startedAt: z.iso.datetime(),
};

export const extensionUploadSchema = z.object({
  ...recorderFields,
  mimeType: z.string().regex(/^video\/[\w.+-]+$/).max(100),
  sizeBytes: z.number().int().positive(),
});
export type ExtensionUploadInput = z.output<typeof extensionUploadSchema>;

const ms = z.number().min(0).max(24 * 3600_000).transform(Math.round);
export const extensionRecordingSchema = z.object({
  ...recorderFields,
  driveFileId: z.string().min(5).max(200),
  durationMs: ms,
  meetingUrl: meetingLink,
  participants: z
    .array(z.object({ name: z.string().trim().max(200), isSelf: z.boolean().default(false), joinedMs: ms, leftMs: ms }))
    .max(1500),
  /** Who spoke when: `speaker` is a position in `participants`. */
  turns: z.array(z.object({ speaker: z.number().int().min(0), startMs: ms, endMs: ms })).max(40_000),
});
export type ExtensionRecordingInput = z.output<typeof extensionRecordingSchema>;

export const shareRecordingSchema = z.object({ classId: zId('cls'), shared: z.boolean() });
export const newFolderSchema = z.object({ name: z.string().trim().min(1, 'Name the folder.').max(100) });
export const chooseFolderSchema = z.object({ folderId: z.string().min(1).max(200) });

/** "Upload a recording" from the classes page: a new class is created for the uploaded file. */
export const uploadNewClassSchema = z.object({
  fileId: zId('fil'),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick the date of the class.'),
  ...recordedClassFields,
});
export type UploadNewClassInput = z.input<typeof uploadNewClassSchema>;

const sec = z
  .number()
  .min(0)
  .max(24 * 3600);
/** A transcript made by the desktop app: pieces of speech with the second each word starts at. */
export const desktopTranscriptSchema = z.object({
  /** Debrief's own name for the model, for usage numbers. */
  model: z.string().regex(/^[a-z0-9-]{1,40}$/),
  language: z.enum(['auto', 'hi', 'en']),
  durationSec: sec,
  segments: z
    .array(
      z.object({
        startSec: sec,
        endSec: sec,
        words: z.array(z.tuple([sec, z.string().max(200)])).max(2000),
      }),
    )
    .max(20_000),
});
export type DesktopTranscriptInput = z.output<typeof desktopTranscriptSchema>;
