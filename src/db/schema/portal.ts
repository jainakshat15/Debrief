import { index, pgEnum, pgTable, text, uniqueIndex } from 'drizzle-orm/pg-core';
import { students } from './batches';
import { classes } from './classes';
import { organizations } from './orgs';
import { idPk, timestamps, tstz } from './_shared';

/**
 * Feature `student_portal`: a student's own progress on things that have no progress row of their own — a class
 * summary they read and the class to-dos (student action items) they ticked off. Assignments, quizzes and study
 * material keep their progress in their owners' tables (submissions, quiz_attempts, content_progress).
 */

export const STUDENT_PROGRESS_KINDS = ['summary_read', 'todo_done'] as const;
export type StudentProgressKind = (typeof STUDENT_PROGRESS_KINDS)[number];
export const studentProgressKindEnum = pgEnum('student_progress_kind', STUDENT_PROGRESS_KINDS);

export const studentProgress = pgTable(
  'student_progress',
  {
    id: idPk('spg'),
    orgId: text()
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    studentId: text()
      .notNull()
      .references(() => students.id, { onDelete: 'cascade' }),
    classId: text()
      .notNull()
      .references(() => classes.id, { onDelete: 'cascade' }),
    kind: studentProgressKindEnum().notNull(),
    /** The class id (`summary_read`) or the class action item id (`todo_done`). */
    refId: text().notNull(),
    doneAt: tstz().notNull(),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex('student_progress_kind_ref_student_uq').on(t.kind, t.refId, t.studentId),
    index('student_progress_student_idx').on(t.studentId, t.classId),
  ],
);
