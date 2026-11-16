import { z } from 'zod';
import { meetingLinkProblem } from './lib/platform';
import { PLAN_PLATFORMS } from './types';

const dateKey = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick a date.');
const timeOfDay = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Pick a time.');

export const planRowSchema = z.object({
  id: z.string().min(1).optional(),
  key: z.string().min(1).max(80),
  title: z.string().trim().max(160),
  subjectId: z.string().min(1).nullable(),
  chapterId: z.string().min(1).nullable(),
  topicId: z.string().min(1).nullable(),
  date: dateKey.nullable(),
  time: timeOfDay.nullable(),
  durationMin: z.coerce.number().int().min(10).max(480),
  batchIds: z.array(z.string().min(1)).max(20),
  studentIds: z.array(z.string().min(1)).max(500),
  note: z.string().trim().max(2000).nullable(),
  materialItemId: z.string().min(1).nullable().optional(),
  classId: z.string().min(1).nullable(),
});

export const fillFromChapterSchema = z.object({
  subjectId: z.string().min(1, 'Pick a subject.'),
  chapterId: z.string().min(1, 'Pick a chapter.'),
  /** Empty = every topic of the chapter. */
  topicIds: z.array(z.string().min(1)).max(200).default([]),
  batchIds: z.array(z.string().min(1)).min(1, 'Pick at least one batch.').max(20),
  startDate: dateKey,
  weekdays: z.array(z.number().int().min(0).max(6)).min(1, 'Pick at least one day.').max(7),
  time: timeOfDay,
  durationMin: z.coerce.number().int().min(10).max(480),
  /** Rows already in the plan (to avoid booking the same batch twice on a day). */
  existingRows: z.array(planRowSchema).max(500).default([]),
  /** Let AI order and group the topics (adds revision/practice sessions where useful). */
  useAi: z.boolean().default(false),
  pace: z.string().trim().max(300).optional(),
});
export type FillFromChapterInput = z.input<typeof fillFromChapterSchema>;

export const checkRowsSchema = z.object({ rows: z.array(planRowSchema).max(500) });

export const savePlanSchema = z
  .object({
    planId: z.string().min(1).optional(),
    name: z.string().trim().min(1, 'Name the plan.').max(120),
    /** Video platform of the plan's classes (the link must be one of its meeting links; "other" = any https link). */
    meetingPlatform: z.enum(PLAN_PLATFORMS).optional(),
    meetingUrl: z.string().trim().max(2000).optional(),
    rows: z.array(planRowSchema).max(500),
  })
  .superRefine((v, ctx) => {
    const problem = meetingLinkProblem(v.meetingPlatform ?? 'other', v.meetingUrl ?? '');
    if (problem) ctx.addIssue({ code: 'custom', path: ['meetingUrl'], message: problem });
  });
export type SavePlanInput = z.input<typeof savePlanSchema>;

export const schedulePlanSchema = z.object({
  planId: z.string().min(1),
  /** Plan item ids to schedule; empty = every ready row. */
  rowIds: z.array(z.string().min(1)).max(500).default([]),
  sendInvites: z.boolean().default(true),
});
export type SchedulePlanInput = z.input<typeof schedulePlanSchema>;

export const holidaySchema = z.object({
  date: dateKey,
  label: z.string().trim().min(1, 'Say what the day is (e.g. Diwali).').max(80),
});

export const aiPlanSchema = z.object({
  sessions: z
    .array(
      z.object({
        title: z.string().min(1).max(160).describe('Short class title'),
        topicIndex: z
          .number()
          .int()
          .min(-1)
          .describe('Index of the main topic in the given list, or -1 for a revision / practice session'),
      }),
    )
    .min(1)
    .max(60),
});

/** Upload a file as a row's pre-class material: the uploaded file becomes a (draft) content library item. */
export const createPlanMaterialSchema = z.object({
  fileId: z.string().min(1),
  title: z.string().trim().min(1, 'Name the file.').max(200),
});
