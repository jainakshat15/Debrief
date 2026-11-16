import { z } from 'zod';
import { CLASS_INVITE_STATUSES } from '@/db/schema/classes';

/** Zod schemas shared by the schedule forms (client) and the actions (server). Isomorphic. */

const dateKey = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick a date.');
const timeOfDay = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Pick a start time.');
const optionalUrl = z
  .string()
  .trim()
  .max(2000)
  .refine((v) => v === '' || /^https:\/\/\S+$/i.test(v), 'Paste a full https:// meeting link.')
  .optional();

export const DURATION_OPTIONS = [30, 45, 60, 75, 90, 120] as const;

export const recurrenceSchema = z.object({
  weekdays: z.array(z.number().int().min(0).max(6)).max(7).default([]),
  until: dateKey,
});

export const classTimingSchema = z.object({
  date: dateKey,
  time: timeOfDay,
  durationMin: z.coerce.number().int().min(10, 'At least 10 minutes.').max(480, 'At most 8 hours.'),
});

export const createClassSchema = classTimingSchema.extend({
  title: z.string().trim().min(1, 'Give the class a title.').max(160),
  description: z.string().trim().max(4000).optional(),
  batchIds: z.array(z.string().min(1)).max(20).default([]),
  /** Extra students on top of the batches (or instead of them). */
  studentIds: z.array(z.string().min(1)).max(500).default([]),
  /** Students removed from the batch selection. */
  excludedStudentIds: z.array(z.string().min(1)).max(500).default([]),
  subjectId: z.string().min(1).nullable().optional(),
  chapterId: z.string().min(1).nullable().optional(),
  topicIds: z.array(z.string().min(1)).max(50).default([]),
  meetingUrl: optionalUrl,
  repeat: z.boolean().default(false),
  recurrence: recurrenceSchema.optional(),
  sendInvites: z.boolean().default(true),
  aiContext: z.string().trim().max(4000).optional(),
  /** Schedule even when a batch already has a class at that time. */
  allowClashes: z.boolean().default(false),
});
export type CreateClassInput = z.input<typeof createClassSchema>;
export type CreateClassValues = z.output<typeof createClassSchema>;

export const updateClassSchema = z.object({
  classId: z.string().min(1),
  title: z.string().trim().min(1, 'Give the class a title.').max(160),
  description: z.string().trim().max(4000).optional(),
  meetingUrl: optionalUrl,
  subjectId: z.string().min(1).nullable().optional(),
  chapterId: z.string().min(1).nullable().optional(),
  topicIds: z.array(z.string().min(1)).max(50).default([]),
  aiContext: z.string().trim().max(4000).optional(),
});
export type UpdateClassInput = z.input<typeof updateClassSchema>;

export const rescheduleClassSchema = classTimingSchema.extend({
  classId: z.string().min(1),
  notifyStudents: z.boolean().default(true),
  allowClashes: z.boolean().default(false),
});
export type RescheduleClassInput = z.input<typeof rescheduleClassSchema>;

export const cancelClassSchema = z.object({
  classId: z.string().min(1),
  scope: z.enum(['one', 'following']).default('one'),
  notifyStudents: z.boolean().default(true),
  reason: z.string().trim().max(500).optional(),
});
export type CancelClassInput = z.input<typeof cancelClassSchema>;

export const startClassNowSchema = z.object({
  classId: z.string().min(1),
  notifyStudents: z.boolean().default(true),
});
export type StartClassNowInput = z.input<typeof startClassNowSchema>;

export const inviteMoreSchema = z.object({
  classId: z.string().min(1),
  studentIds: z.array(z.string().min(1)).min(1, 'Pick at least one student.').max(500),
});

export const rsvpSchema = z.object({
  classId: z.string().min(1),
  response: z.enum(CLASS_INVITE_STATUSES).exclude(['pending']),
});
export type RsvpInput = z.input<typeof rsvpSchema>;

export const clashCheckSchema = classTimingSchema.extend({
  batchIds: z.array(z.string().min(1)).max(20).default([]),
  studentIds: z.array(z.string().min(1)).max(500).default([]),
  excludeClassId: z.string().min(1).optional(),
  repeat: z.boolean().default(false),
  recurrence: recurrenceSchema.optional(),
});
export type ClashCheckInput = z.input<typeof clashCheckSchema>;
