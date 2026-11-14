import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  real,
  text,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { users } from './auth';
import { batches, students } from './batches';
import { classes } from './classes';
import { contentItems, contentShares, quizzes } from './content';
import { organizations } from './orgs';
import { chapters, subjects } from './syllabus';
import { audienceKindEnum, difficultyEnum, idPk, timestamps, tstz } from './_shared';

/** Features `assignments` (assignments, assignment_audiences, submissions), `quizzes` (quiz_attempts), grades. */

/** Kinds of files a student may upload to an assignment (empty list on the assignment = any document or image). */
export const SUBMISSION_FILE_KINDS = ['pdf', 'image', 'document', 'spreadsheet', 'slides', 'text', 'zip'] as const;
export type SubmissionFileKind = (typeof SUBMISSION_FILE_KINDS)[number];

export interface RubricCriterion {
  id: string;
  label: string;
  points: number;
}

export const ASSIGNMENT_STATUSES = ['draft', 'published', 'closed'] as const;
export type AssignmentStatus = (typeof ASSIGNMENT_STATUSES)[number];
export const assignmentStatusEnum = pgEnum('assignment_status', ASSIGNMENT_STATUSES);

export const assignments = pgTable(
  'assignments',
  {
    id: idPk('asg'),
    orgId: text()
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    teacherId: text()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    title: text().notNull(),
    instructions: text(),
    classId: text().references(() => classes.id, { onDelete: 'set null' }),
    subjectId: text().references(() => subjects.id, { onDelete: 'set null' }),
    chapterId: text().references(() => chapters.id, { onDelete: 'set null' }),
    topicIds: text()
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    difficulty: difficultyEnum(),
    marks: integer().notNull().default(10),
    dueAt: tstz(),
    allowText: boolean().notNull().default(true),
    allowFiles: boolean().notNull().default(true),
    /** File limits for submissions: max files, max size per file (MB), allowed kinds (empty = any document/image). */
    maxFiles: integer().notNull().default(5),
    maxFileMb: integer().notNull().default(20),
    fileKinds: text()
      .array()
      .$type<SubmissionFileKind[]>()
      .notNull()
      .default(sql`'{}'::text[]`),
    /** Late policy: accept late work (until `lateUntil`, or any time when null) with a penalty in percent. */
    allowLate: boolean().notNull().default(false),
    lateUntil: tstz(),
    latePenaltyPct: integer().notNull().default(0),
    /** Optional rubric; criterion points add up to (at most) `marks`. */
    rubric: jsonb().$type<RubricCriterion[]>(),
    /** When the automatic reminder to students who haven't submitted goes out (null = no reminder). */
    remindAt: tstz(),
    lastRemindedAt: tstz(),
    status: assignmentStatusEnum().notNull().default('draft'),
    /** Teacher's attachments (files ids). */
    attachmentFileIds: text()
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    /** Attached study material (content item ids). */
    contentItemIds: text()
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    publishedAt: tstz(),
    ...timestamps(),
  },
  (t) => [
    index('assignments_org_teacher_idx').on(t.orgId, t.teacherId),
    index('assignments_class_idx').on(t.classId),
    check('assignments_marks_nonneg', sql`${t.marks} >= 0`),
    check('assignments_penalty_range', sql`${t.latePenaltyPct} between 0 and 100`),
    check('assignments_file_limits', sql`${t.maxFiles} between 0 and 20 and ${t.maxFileMb} between 1 and 500`),
  ],
);

/** Who an assignment is for: whole batches and/or specific students. */
export const assignmentAudiences = pgTable(
  'assignment_audiences',
  {
    id: idPk('aau'),
    orgId: text()
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    assignmentId: text()
      .notNull()
      .references(() => assignments.id, { onDelete: 'cascade' }),
    audienceKind: audienceKindEnum().notNull(),
    batchId: text().references(() => batches.id, { onDelete: 'cascade' }),
    studentId: text().references(() => students.id, { onDelete: 'cascade' }),
    ...timestamps(),
  },
  (t) => [
    index('assignment_audiences_assignment_idx').on(t.assignmentId),
    index('assignment_audiences_student_idx').on(t.studentId),
    index('assignment_audiences_batch_idx').on(t.batchId),
    check(
      'assignment_audiences_one_target',
      sql`(${t.audienceKind} = 'batch' and ${t.batchId} is not null and ${t.studentId} is null) or (${t.audienceKind} = 'student' and ${t.studentId} is not null and ${t.batchId} is null)`,
    ),
  ],
);

/** opened → submitted → graded (→ returned when the teacher asks for a redo). "Overdue" is derived from dueAt. */
export const SUBMISSION_STATUSES = ['opened', 'submitted', 'graded', 'returned'] as const;
export type SubmissionStatus = (typeof SUBMISSION_STATUSES)[number];
export const submissionStatusEnum = pgEnum('submission_status', SUBMISSION_STATUSES);

export const submissions = pgTable(
  'submissions',
  {
    id: idPk('smb'),
    orgId: text()
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    assignmentId: text()
      .notNull()
      .references(() => assignments.id, { onDelete: 'cascade' }),
    studentId: text()
      .notNull()
      .references(() => students.id, { onDelete: 'cascade' }),
    status: submissionStatusEnum().notNull().default('opened'),
    text: text(),
    fileIds: text()
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    openedAt: tstz(),
    submittedAt: tstz(),
    late: boolean().notNull().default(false),
    /** Number of times the student submitted (resubmissions count). */
    attempts: integer().notNull().default(0),
    /** Per-student deadline extension (overrides the assignment's dueAt and lateUntil). */
    extendedDueAt: tstz(),
    /** Late penalty in percent applied to this submission's grade (fixed at submit time). */
    penaltyPct: integer().notNull().default(0),
    /** Marks the teacher gave before the late penalty; `score` is the final mark after it. */
    rawScore: real(),
    score: real(),
    rubricScores: jsonb().$type<Record<string, number>>(),
    feedback: text(),
    gradedAt: tstz(),
    gradedById: text().references(() => users.id, { onDelete: 'set null' }),
    returnedAt: tstz(),
    /** Student asked the teacher to look at the grade again. */
    regradeRequestedAt: tstz(),
    regradeReason: text(),
    regradeResolvedAt: tstz(),
    remindedAt: tstz(),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex('submissions_assignment_student_uq').on(t.assignmentId, t.studentId),
    index('submissions_student_idx').on(t.studentId),
    index('submissions_org_status_idx').on(t.orgId, t.status),
  ],
);

export const QUIZ_ATTEMPT_STATUSES = ['in_progress', 'submitted', 'auto_submitted'] as const;
export type QuizAttemptStatus = (typeof QUIZ_ATTEMPT_STATUSES)[number];
export const quizAttemptStatusEnum = pgEnum('quiz_attempt_status', QUIZ_ATTEMPT_STATUSES);

export interface QuizAnswer {
  questionId: string;
  /** Selected option indexes (single/multi/true_false), in the question's original option order. */
  selected?: number[];
  /** Typed answer (short, numeric, long). */
  text?: string;
  correct?: boolean;
  earned?: number;
  usedSec?: number;
  /** Long answers waiting for the teacher's marks. */
  pending?: boolean;
  /** Teacher's comment on a manually graded answer. */
  feedback?: string;
  /** Per-question timer ran out before an answer arrived. */
  timedOut?: boolean;
}

export type ScoreByDifficulty = Partial<Record<'easy' | 'medium' | 'hard', { right: number; total: number }>>;

export const quizAttempts = pgTable(
  'quiz_attempts',
  {
    id: idPk('qat'),
    orgId: text()
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    quizId: text()
      .notNull()
      .references(() => quizzes.id, { onDelete: 'cascade' }),
    contentItemId: text()
      .notNull()
      .references(() => contentItems.id, { onDelete: 'cascade' }),
    shareId: text().references(() => contentShares.id, { onDelete: 'set null' }),
    studentId: text()
      .notNull()
      .references(() => students.id, { onDelete: 'cascade' }),
    attemptNo: integer().notNull().default(1),
    status: quizAttemptStatusEnum().notNull().default('in_progress'),
    startedAt: tstz().notNull().defaultNow(),
    submittedAt: tstz(),
    usedSec: integer(),
    answers: jsonb().$type<QuizAnswer[]>().notNull().default([]),
    score: real(),
    maxScore: real(),
    correctCount: integer(),
    questionCount: integer(),
    byDifficulty: jsonb().$type<ScoreByDifficulty>(),
    /** Server-authoritative end time (null = untimed). Answers after it (plus a short grace) are rejected. */
    deadlineAt: tstz(),
    /** Question ids in the order this attempt shows them (shuffled per attempt when the quiz asks for it). */
    questionOrder: text()
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    /** Option display order per question id (shuffled per attempt). */
    optionOrders: jsonb().$type<Record<string, number[]>>().notNull().default({}),
    /** Per-question timers: the question on screen and when it started. */
    currentIndex: integer().notNull().default(0),
    currentStartedAt: tstz(),
    /** Has long answers waiting for manual marks. */
    needsGrading: boolean().notNull().default(false),
    gradedAt: tstz(),
    gradedById: text().references(() => users.id, { onDelete: 'set null' }),
    passed: boolean(),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex('quiz_attempts_quiz_student_no_uq').on(t.quizId, t.studentId, t.attemptNo),
    index('quiz_attempts_student_idx').on(t.studentId),
    index('quiz_attempts_org_grading_idx').on(t.orgId, t.needsGrading),
  ],
);

/** Progress on shared non-graded content (opened / done). */
export const CONTENT_PROGRESS_STATUSES = ['opened', 'done'] as const;
export const contentProgressStatusEnum = pgEnum('content_progress_status', CONTENT_PROGRESS_STATUSES);

export const contentProgress = pgTable(
  'content_progress',
  {
    id: idPk('cpg'),
    orgId: text()
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    contentItemId: text()
      .notNull()
      .references(() => contentItems.id, { onDelete: 'cascade' }),
    studentId: text()
      .notNull()
      .references(() => students.id, { onDelete: 'cascade' }),
    status: contentProgressStatusEnum().notNull().default('opened'),
    openedAt: tstz(),
    doneAt: tstz(),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex('content_progress_item_student_uq').on(t.contentItemId, t.studentId),
    index('content_progress_student_idx').on(t.studentId),
  ],
);

export const GRADE_SOURCES = ['assignment', 'quiz', 'practice', 'manual'] as const;
export type GradeSource = (typeof GRADE_SOURCES)[number];
export const gradeSourceEnum = pgEnum('grade_source', GRADE_SOURCES);

/** Flattened marks ledger (one row per graded thing per student) for insights and report cards. */
export const grades = pgTable(
  'grades',
  {
    id: idPk('grd'),
    orgId: text()
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    studentId: text()
      .notNull()
      .references(() => students.id, { onDelete: 'cascade' }),
    teacherId: text().references(() => users.id, { onDelete: 'set null' }),
    source: gradeSourceEnum().notNull(),
    /** Id of the submission / quiz attempt / content item. */
    sourceId: text().notNull(),
    title: text().notNull(),
    classId: text().references(() => classes.id, { onDelete: 'set null' }),
    topicIds: text()
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    score: real().notNull(),
    maxScore: real().notNull(),
    gradedAt: tstz().notNull(),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex('grades_source_student_uq').on(t.source, t.sourceId, t.studentId),
    index('grades_student_idx').on(t.studentId, t.gradedAt),
    index('grades_org_teacher_idx').on(t.orgId, t.teacherId),
  ],
);
