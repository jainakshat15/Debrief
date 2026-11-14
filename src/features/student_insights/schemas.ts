import { z } from 'zod';
import { zId } from '@/lib/validation';
import { THRESHOLD_LIMITS } from './risk';

/** Zod schemas shared by insight forms and actions. Isomorphic. */

export const noteText = z
  .string()
  .trim()
  .min(1, 'Write something first.')
  .max(5000, 'Keep notes under 5,000 characters');

export const addNoteInput = z.object({
  studentId: zId('stu'),
  text: noteText,
  classId: zId('cls').nullable().default(null),
});

export const updateNoteInput = z.object({
  noteId: zId('snt'),
  text: z
    .string()
    .trim()
    .min(1, 'A note can’t be empty. Delete it instead.')
    .max(5000, 'Keep notes under 5,000 characters')
    .optional(),
  classId: zId('cls').nullable().optional(),
  pinned: z.boolean().optional(),
});

export const deleteNoteInput = z.object({ noteId: zId('snt') });

export const SNOOZE_OPTIONS = [7, 14, 30] as const;

export const dismissFlagInput = z.object({
  flagId: zId('sfl'),
  /** Days to hide the flag; null hides it until the student is back on track. */
  snoozeDays: z
    .number()
    .int()
    .refine((n) => (SNOOZE_OPTIONS as readonly number[]).includes(n), 'Pick 7, 14 or 30 days')
    .nullable()
    .default(null),
});

export const flagIdInput = z.object({ flagId: zId('sfl') });

const bounded = (key: keyof typeof THRESHOLD_LIMITS, label: string) =>
  z.coerce
    .number()
    .int('Use a whole number')
    .min(THRESHOLD_LIMITS[key].min, `${label}: at least ${THRESHOLD_LIMITS[key].min}`)
    .max(THRESHOLD_LIMITS[key].max, `${label}: at most ${THRESHOLD_LIMITS[key].max}`);

export const thresholdsInput = z.object({
  attendancePct: bounded('attendancePct', 'Attendance'),
  averagePct: bounded('averagePct', 'Average score'),
  scoreDropPts: bounded('scoreDropPts', 'Score drop'),
  inactiveDays: bounded('inactiveDays', 'Inactive days'),
  flagAt: bounded('flagAt', 'Risk points'),
});
