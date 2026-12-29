import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
} from 'drizzle-orm/pg-core';
import { users } from './auth';
import { batches, students } from './batches';
import { organizations } from './orgs';
import { chapters, subjects, topics } from './syllabus';
import {
  createdAt,
  difficultyEnum,
  idPk,
  meetingPlatformEnum,
  recordingSourceEnum,
  timestamps,
  tstz,
} from './_shared';

/**
 * Feature `scheduling` (classes, class_batches, class_invites) and `planner` (plans, plan_items).
 *
 * Lifecycle: scheduled → bot_joining → recording → processing → needs_review → ready | failed | cancelled.
 * Uploads skip bot_joining/recording. `needs_review` = processed, waiting for the teacher's quick review.
 * `completed` = the class happened but nothing was recorded (set automatically after the end time).
 * Allowed transitions live in `src/features/scheduling/lib/status.ts` (`markClassStatus`).
 */
export const CLASS_STATUSES = [
  'scheduled',
  'bot_joining',
  'recording',
  'processing',
  'needs_review',
  'ready',
  'failed',
  'cancelled',
  'completed',
] as const;
export type ClassStatus = (typeof CLASS_STATUSES)[number];
export const classStatusEnum = pgEnum('class_status', CLASS_STATUSES);

/** Quick review modes: "Let AI decide" / "Check AI's list" / "My own list". */
export const REVIEW_MODES = ['auto', 'check', 'manual'] as const;
export type ReviewMode = (typeof REVIEW_MODES)[number];
export const reviewModeEnum = pgEnum('review_mode', REVIEW_MODES);

/** Sections the teacher shares with students after review. Missing key = shared. */
export interface ClassSections {
  summary?: boolean;
  recording?: boolean;
  /** The recording was shared by itself (a class without a summary). */
  recordingShared?: boolean;
  todos?: boolean;
  content?: boolean;
  qa?: boolean;
}

/** Weekly recurrence of a class series (wall-clock in `classes.timeZone`). */
export interface ClassRecurrence {
  freq: 'weekly';
  /** 0 = Sunday … 6 = Saturday. */
  weekdays: number[];
  /** Last date (inclusive), "YYYY-MM-DD" in the class time zone. */
  until: string;
}

export interface ClassReviewSetup {
  mode: ReviewMode;
  notes?: string;
  contentTypes: string[];
  difficulty?: 'easy' | 'medium' | 'hard' | 'mixed';
  submittedAt: string;
}

export const classes = pgTable(
  'classes',
  {
    id: idPk('cls'),
    orgId: text()
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    /** Host teacher. */
    teacherId: text()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    title: text().notNull(),
    description: text(),
    status: classStatusEnum().notNull().default('scheduled'),
    startsAt: tstz().notNull(),
    durationMin: integer().notNull().default(60),
    /** IANA zone the class was scheduled in (the teacher's zone); recurrence expands in it. */
    timeZone: text().notNull().default('Asia/Kolkata'),
    /** Classes created together by a weekly recurrence share the id of the first class of the series. */
    seriesId: text(),
    recurrence: jsonb().$type<ClassRecurrence>(),
    endedAt: tstz(),
    meetingUrl: text(),
    meetingPlatform: meetingPlatformEnum(),
    /** How it is (or was) recorded; null = not recorded. */
    recordingSource: recordingSourceEnum(),
    subjectId: text().references(() => subjects.id, { onDelete: 'set null' }),
    chapterId: text().references(() => chapters.id, { onDelete: 'set null' }),
    /** Curriculum topics planned for this class. */
    plannedTopicIds: text()
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    /** Class-level AI context layer. */
    aiContext: text(),
    reviewMode: reviewModeEnum(),
    reviewSetup: jsonb().$type<ClassReviewSetup>(),
    difficulty: difficultyEnum(),
    /** Content types the AI creates automatically when processing finishes. */
    autoContentTypes: text()
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    sections: jsonb().$type<ClassSections>(),
    invitesSentAt: tstz(),
    planItemId: text().references((): AnyPgColumn => planItems.id, { onDelete: 'set null' }),
    cancelledAt: tstz(),
    failureReason: text(),
    reviewedAt: tstz(),
    ...timestamps(),
  },
  (t) => [
    index('classes_org_starts_idx').on(t.orgId, t.startsAt),
    index('classes_teacher_starts_idx').on(t.teacherId, t.startsAt),
    index('classes_org_status_idx').on(t.orgId, t.status),
    index('classes_series_idx').on(t.seriesId),
  ],
);

export const classBatches = pgTable(
  'class_batches',
  {
    classId: text()
      .notNull()
      .references(() => classes.id, { onDelete: 'cascade' }),
    batchId: text()
      .notNull()
      .references(() => batches.id, { onDelete: 'cascade' }),
    orgId: text()
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.classId, t.batchId] }), index('class_batches_batch_idx').on(t.batchId)],
);

export const CLASS_INVITE_STATUSES = ['pending', 'accepted', 'declined'] as const;
export type ClassInviteStatus = (typeof CLASS_INVITE_STATUSES)[number];
export const classInviteStatusEnum = pgEnum('class_invite_status', CLASS_INVITE_STATUSES);

/** Per-student invitation to a class (calendar invite / email). */
export const classInvites = pgTable(
  'class_invites',
  {
    classId: text()
      .notNull()
      .references(() => classes.id, { onDelete: 'cascade' }),
    studentId: text()
      .notNull()
      .references(() => students.id, { onDelete: 'cascade' }),
    orgId: text()
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    status: classInviteStatusEnum().notNull().default('pending'),
    sentAt: tstz(),
    respondedAt: tstz(),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.classId, t.studentId] }),
    index('class_invites_student_idx').on(t.studentId),
  ],
);

// ---------------------------------------------------------------- planner

export const plans = pgTable(
  'plans',
  {
    id: idPk('pln'),
    orgId: text()
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    teacherId: text()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text().notNull(),
    meetingPlatform: meetingPlatformEnum(),
    /** Default meeting link for classes created from this plan (optional). */
    meetingUrl: text(),
    /** Settings the plan was filled from (batches, chapter, weekdays, time) so it can be re-filled. */
    settings: jsonb().$type<PlanSettings>(),
    timeZone: text().notNull().default('Asia/Kolkata'),
    archivedAt: tstz(),
    ...timestamps(),
  },
  (t) => [index('plans_org_teacher_idx').on(t.orgId, t.teacherId)],
);

export interface PlanSettings {
  batchIds: string[];
  subjectId: string | null;
  chapterId: string | null;
  startDate: string;
  weekdays: number[];
  time: string;
  durationMin: number;
  topicsPerSession: number;
}

/** Days off the teacher enters (holidays, exams); the planner skips them and flags clashes. */
export const teacherHolidays = pgTable(
  'teacher_holidays',
  {
    orgId: text()
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    teacherId: text()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** "YYYY-MM-DD" in the teacher's time zone. */
    date: date({ mode: 'string' }).notNull(),
    label: text().notNull(),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.orgId, t.teacherId, t.date] })],
);

export const planItems = pgTable(
  'plan_items',
  {
    id: idPk('pli'),
    planId: text()
      .notNull()
      .references(() => plans.id, { onDelete: 'cascade' }),
    orgId: text()
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    position: integer().notNull().default(0),
    title: text().notNull(),
    subjectId: text().references(() => subjects.id, { onDelete: 'set null' }),
    chapterId: text().references(() => chapters.id, { onDelete: 'set null' }),
    topicId: text().references(() => topics.id, { onDelete: 'set null' }),
    /** Wall-clock date and time in the teacher's time zone. */
    date: date({ mode: 'string' }),
    time: text(),
    durationMin: integer().notNull().default(60),
    batchIds: text()
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    studentIds: text()
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    note: text(),
    fileId: text(),
    /**
     * Pre-class material (a content library item, picked or uploaded): shared with the row's batches/students as
     * this class's content when the row is scheduled. No FK so the schema files stay independent; the planner checks
     * ownership on save.
     */
    contentItemId: text(),
    /** Set once the row has been scheduled into a real class. */
    classId: text().references((): AnyPgColumn => classes.id, { onDelete: 'set null' }),
    ...timestamps(),
  },
  (t) => [index('plan_items_plan_idx').on(t.planId, t.position)],
);
