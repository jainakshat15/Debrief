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

/** Ad-hoc "Record by link": a class is created for a meeting that is happening now. */
export const recordAdHocSchema = z.object({
  title: z.string().trim().min(1, 'Give the class a name').max(200),
  meetingUrl: zHttpUrl,
  batchIds: z.array(zId('bat')).max(20).default([]),
});
