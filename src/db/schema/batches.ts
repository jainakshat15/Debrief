import { sql } from 'drizzle-orm';
import { index, integer, pgEnum, pgTable, primaryKey, text, uniqueIndex } from 'drizzle-orm/pg-core';
import { users } from './auth';
import { organizations } from './orgs';
import { createdAt, idPk, timestamps, tstz } from './_shared';

/**
 * Core (not a feature): the per-workspace student roster, batches and enrollments.
 *
 * A `students` row is a person on a workspace's roster. It exists before the person has an account (teachers import
 * rosters; email-only delivery works without accounts) and is linked to `users` when they accept an invite.
 * All per-student data (attendance, submissions, notes…) references `students.id`, so it is naturally org-scoped.
 */

export const STUDENT_SOURCES = ['invite', 'import', 'class', 'manual'] as const;
export type StudentSource = (typeof STUDENT_SOURCES)[number];
export const studentSourceEnum = pgEnum('student_source', STUDENT_SOURCES);

export const students = pgTable(
  'students',
  {
    id: idPk('stu'),
    orgId: text()
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    /** Linked account (null until the student accepts an invite / signs up). */
    userId: text().references(() => users.id, { onDelete: 'set null' }),
    name: text().notNull(),
    /** Stored lower-case. Unique per workspace. */
    email: text().notNull(),
    phone: text(),
    addedVia: studentSourceEnum().notNull().default('manual'),
    addedById: text().references(() => users.id, { onDelete: 'set null' }),
    invitedAt: tstz(),
    joinedAt: tstz(),
    archivedAt: tstz(),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex('students_org_email_uq').on(t.orgId, t.email),
    uniqueIndex('students_org_user_uq')
      .on(t.orgId, t.userId)
      .where(sql`${t.userId} is not null`),
    index('students_user_idx').on(t.userId),
  ],
);

export const BATCH_KINDS = ['cohort', 'group'] as const;
export type BatchKind = (typeof BATCH_KINDS)[number];
export const batchKindEnum = pgEnum('batch_kind', BATCH_KINDS);

export const BATCH_COLORS = ['accent', 'blue', 'violet', 'amber', 'red', 'green'] as const;
export type BatchColor = (typeof BATCH_COLORS)[number];

/** A group of students in one workspace. `cohort` = a real class; `group` = an ad-hoc tag ("Needs support"). */
export const batches = pgTable(
  'batches',
  {
    id: idPk('bat'),
    orgId: text()
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    name: text().notNull(),
    kind: batchKindEnum().notNull().default('cohort'),
    color: text().$type<BatchColor>().notNull().default('accent'),
    description: text(),
    expectedSize: integer(),
    createdById: text().references(() => users.id, { onDelete: 'set null' }),
    archivedAt: tstz(),
    ...timestamps(),
  },
  (t) => [uniqueIndex('batches_org_name_uq').on(t.orgId, t.name), index('batches_org_idx').on(t.orgId)],
);

export const BATCH_TEACHER_ROLES = ['lead', 'assistant'] as const;
export type BatchTeacherRole = (typeof BATCH_TEACHER_ROLES)[number];
export const batchTeacherRoleEnum = pgEnum('batch_teacher_role', BATCH_TEACHER_ROLES);

export const batchTeachers = pgTable(
  'batch_teachers',
  {
    batchId: text()
      .notNull()
      .references(() => batches.id, { onDelete: 'cascade' }),
    userId: text()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    orgId: text()
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    role: batchTeacherRoleEnum().notNull().default('lead'),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.batchId, t.userId] }),
    index('batch_teachers_user_idx').on(t.userId, t.orgId),
  ],
);

export const ENROLLMENT_STATUSES = ['active', 'removed'] as const;
export type EnrollmentStatus = (typeof ENROLLMENT_STATUSES)[number];
export const enrollmentStatusEnum = pgEnum('enrollment_status', ENROLLMENT_STATUSES);

export const enrollments = pgTable(
  'enrollments',
  {
    batchId: text()
      .notNull()
      .references(() => batches.id, { onDelete: 'cascade' }),
    studentId: text()
      .notNull()
      .references(() => students.id, { onDelete: 'cascade' }),
    orgId: text()
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    status: enrollmentStatusEnum().notNull().default('active'),
    joinedAt: createdAt(),
    removedAt: tstz(),
  },
  (t) => [
    primaryKey({ columns: [t.batchId, t.studentId] }),
    index('enrollments_student_idx').on(t.studentId),
  ],
);
