import { z } from 'zod';
import { SUBMISSION_FILE_KINDS } from '@/db/schema/assessments';
import { zId } from '@/lib/validation';

/** Zod schemas shared by assignment forms (client) and actions (server). Isomorphic. */

const DIFFICULTY_LEVELS = ['easy', 'medium', 'hard', 'mixed'] as const;

export const rubricCriterionSchema = z.object({
  id: z.string().trim().min(1).max(40),
  label: z.string().trim().min(1, 'Name this criterion').max(120),
  points: z.number().int().min(1, 'At least 1 mark').max(1000),
});

/** Hours before the due date the automatic reminder goes out (0 = no reminder). */
export const REMINDER_OPTIONS = [0, 2, 24, 48] as const;

const dateOrNull = z
  .union([z.date(), z.string().min(1), z.null()])
  .optional()
  .transform((v, ctx) => {
    if (v === undefined || v === null) return null;
    const d = v instanceof Date ? v : new Date(v);
    if (Number.isNaN(d.getTime())) {
      ctx.addIssue({ code: 'custom', message: 'Pick a valid date and time' });
      return z.NEVER;
    }
    return d;
  });

export const assignmentFields = z.object({
  title: z.string().trim().min(1, 'Give the assignment a title').max(160, 'Keep the title under 160 characters'),
  instructions: z.string().trim().max(20_000, 'Instructions are too long').default(''),
  batchIds: z.array(zId('bat')).max(50).default([]),
  studentIds: z.array(zId('stu')).max(500).default([]),
  dueAt: dateOrNull,
  marks: z.coerce.number().int('Use whole marks').min(0, 'Marks can’t be negative').max(1000).default(10),
  allowText: z.boolean().default(true),
  allowFiles: z.boolean().default(true),
  maxFiles: z.coerce.number().int().min(1, 'At least 1 file').max(20, 'Up to 20 files').default(5),
  maxFileMb: z.coerce.number().int().min(1, 'At least 1 MB').max(100, 'Up to 100 MB per file').default(20),
  fileKinds: z.array(z.enum(SUBMISSION_FILE_KINDS)).default([]),
  allowLate: z.boolean().default(false),
  lateUntil: dateOrNull,
  latePenaltyPct: z.coerce.number().int().min(0, '0 to 100%').max(100, '0 to 100%').default(0),
  difficulty: z.enum(DIFFICULTY_LEVELS).nullable().default(null),
  classId: zId('cls').nullable().default(null),
  /** Syllabus links (kept as stored when `syllabus` is off). */
  subjectId: zId('sub').nullable().default(null),
  chapterId: zId('chp').nullable().default(null),
  topicIds: z.array(zId('top')).max(50).default([]),
  /** Study material from the content library (kept as stored when `content_library` is off). */
  contentItemIds: z.array(zId('cnt')).max(20, 'Up to 20 study materials').default([]),
  attachmentFileIds: z.array(zId('fil')).max(10, 'Up to 10 attachments').default([]),
  rubric: z.array(rubricCriterionSchema).max(12).nullable().default(null),
  remindBeforeHours: z.coerce
    .number()
    .int()
    .refine((n) => (REMINDER_OPTIONS as readonly number[]).includes(n), 'Pick a reminder option')
    .default(24),
});

export type AssignmentFieldsInput = z.input<typeof assignmentFields>;
export type AssignmentFields = z.output<typeof assignmentFields>;

/** Cross-field rules shared by create and update. */
export const assignmentInput = assignmentFields.superRefine((v, ctx) => {
  if (!v.allowText && !v.allowFiles) {
    ctx.addIssue({ code: 'custom', path: ['allowText'], message: 'Let students type an answer, upload files, or both' });
  }
  if (v.allowLate && v.lateUntil && v.dueAt && v.lateUntil.getTime() <= v.dueAt.getTime()) {
    ctx.addIssue({ code: 'custom', path: ['lateUntil'], message: 'Late work must be accepted until after the due date' });
  }
  if (v.allowLate && !v.dueAt) {
    ctx.addIssue({ code: 'custom', path: ['allowLate'], message: 'Set a due date to accept late work' });
  }
  if (v.rubric?.length) {
    const total = v.rubric.reduce((s, c) => s + c.points, 0);
    if (total !== v.marks) {
      ctx.addIssue({
        code: 'custom',
        path: ['rubric'],
        message: `Rubric marks add up to ${total}; the assignment is out of ${v.marks}`,
      });
    }
  }
});

export const saveAssignmentInput = z.object({
  id: zId('asg').optional(),
  /** Share straight away (draft → shared). */
  share: z.boolean().default(false),
  fields: assignmentInput,
});

export const assignmentIdInput = z.object({ assignmentId: zId('asg') });

/** Remind everyone who still owes the work, or only these students (per-row / per-column Remind). */
export const remindInput = assignmentIdInput.extend({
  studentIds: z.array(zId('stu')).min(1).max(500).optional(),
});

export const extendDeadlineInput = z.object({
  assignmentId: zId('asg'),
  studentId: zId('stu'),
  /** null removes the extension. */
  dueAt: dateOrNull,
});

export const gradeInput = z.object({
  submissionId: zId('smb'),
  score: z.coerce.number().min(0, 'Marks can’t be negative'),
  rubricScores: z.record(z.string(), z.number().min(0)).nullable().default(null),
  feedback: z.string().trim().max(10_000, 'Feedback is too long').default(''),
});

export const bulkGradeInput = z.object({
  submissionIds: z.array(zId('smb')).min(1, 'Pick at least one submission').max(200),
  score: z.coerce.number().min(0, 'Marks can’t be negative'),
  feedback: z.string().trim().max(10_000).default(''),
});

export const returnInput = z.object({
  submissionId: zId('smb'),
  feedback: z.string().trim().min(1, 'Tell the student what to change').max(10_000),
});

export const uploadRequestInput = z.object({
  assignmentId: zId('asg').optional(),
  filename: z.string().trim().min(1).max(255),
  mimeType: z.string().trim().min(3).max(127),
  sizeBytes: z.number().int().positive(),
});

export const submitWorkInput = z.object({
  assignmentId: zId('asg'),
  text: z.string().trim().max(50_000, 'Your answer is too long').default(''),
  fileIds: z.array(zId('fil')).max(20).default([]),
});

export const regradeInput = z.object({
  assignmentId: zId('asg'),
  reason: z.string().trim().min(5, 'Say what you’d like your teacher to look at').max(2000),
});
