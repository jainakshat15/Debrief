import { sql } from 'drizzle-orm';
import { boolean, index, integer, jsonb, pgEnum, pgTable, text, uniqueIndex } from 'drizzle-orm/pg-core';
import { users } from './auth';
import { students } from './batches';
import { classes } from './classes';
import { organizations } from './orgs';
import { idPk, timestamps, tstz } from './_shared';

/** Feature `student_insights`: private teacher notes and falling-behind flags. */

/** Private to the author; never shown to students. */
export const studentNotes = pgTable(
  'student_notes',
  {
    id: idPk('snt'),
    orgId: text()
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    studentId: text()
      .notNull()
      .references(() => students.id, { onDelete: 'cascade' }),
    authorId: text()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    classId: text().references(() => classes.id, { onDelete: 'set null' }),
    text: text().notNull(),
    pinned: boolean().notNull().default(false),
    editedAt: tstz(),
    ...timestamps(),
  },
  (t) => [index('student_notes_student_author_idx').on(t.studentId, t.authorId)],
);

export const STUDENT_FLAG_KINDS = ['falling_behind', 'manual'] as const;
export type StudentFlagKind = (typeof STUDENT_FLAG_KINDS)[number];
export const studentFlagKindEnum = pgEnum('student_flag_kind', STUDENT_FLAG_KINDS);

export const STUDENT_FLAG_STATUSES = ['open', 'dismissed', 'resolved'] as const;
export type StudentFlagStatus = (typeof STUDENT_FLAG_STATUSES)[number];
export const studentFlagStatusEnum = pgEnum('student_flag_status', STUDENT_FLAG_STATUSES);

export const FLAG_RULES = [
  'missed_deadlines',
  'low_average',
  'low_attendance',
  'falling_scores',
  'inactive',
  'manual',
] as const;
export type FlagRule = (typeof FLAG_RULES)[number];

/** One reason behind a risk score, e.g. { rule: 'missed_deadlines', points: 4, text: '2 missed deadlines' }. */
export interface FlagReason {
  rule: FlagRule;
  points: number;
  text: string;
}

export const studentFlags = pgTable(
  'student_flags',
  {
    id: idPk('sfl'),
    orgId: text()
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    studentId: text()
      .notNull()
      .references(() => students.id, { onDelete: 'cascade' }),
    /** Teacher the flag is for. */
    teacherId: text()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    kind: studentFlagKindEnum().notNull(),
    status: studentFlagStatusEnum().notNull().default('open'),
    riskScore: integer().notNull().default(0),
    reasons: jsonb().$type<FlagReason[]>().notNull().default([]),
    computedAt: tstz().notNull().defaultNow(),
    dismissedById: text().references(() => users.id, { onDelete: 'set null' }),
    dismissedAt: tstz(),
    /** A dismissed flag comes back after this time if the student is still behind (null = until they recover). */
    snoozedUntil: tstz(),
    resolvedAt: tstz(),
    ...timestamps(),
  },
  (t) => [
    index('student_flags_teacher_status_idx').on(t.teacherId, t.status),
    index('student_flags_student_idx').on(t.studentId),
    /** At most one live (open or dismissed) flag per teacher, student and kind. */
    uniqueIndex('student_flags_live_uq')
      .on(t.orgId, t.teacherId, t.studentId, t.kind)
      .where(sql`${t.status} <> 'resolved'`),
  ],
);

/** Falling-behind thresholds, per teacher (Settings → Students). Missing row = defaults. */
export const insightSettings = pgTable('insight_settings', {
  userId: text()
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  /** Attendance below this percent (with at least 2 recorded classes) counts against the student. */
  attendancePct: integer().notNull().default(75),
  /** Average score below this percent counts against the student. */
  averagePct: integer().notNull().default(60),
  /** A drop of this many points between the earlier and the latest marks counts as falling scores. */
  scoreDropPts: integer().notNull().default(15),
  /** No submissions, quiz attempts or attendance for this many days counts as inactive. */
  inactiveDays: integer().notNull().default(14),
  /** Risk points needed to flag a student. */
  flagAt: integer().notNull().default(3),
  ...timestamps(),
});
