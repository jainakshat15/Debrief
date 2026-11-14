import { index, integer, pgTable, primaryKey, text } from 'drizzle-orm/pg-core';
import { users } from './auth';
import { batches } from './batches';
import { organizations } from './orgs';
import { createdAt, idPk, timestamps, tstz } from './_shared';

/** Feature `syllabus`: subject → chapter → topic, owned by a teacher inside a workspace. */

export const subjects = pgTable(
  'subjects',
  {
    id: idPk('sub'),
    orgId: text()
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    ownerId: text()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text().notNull(),
    description: text(),
    position: integer().notNull().default(0),
    archivedAt: tstz(),
    ...timestamps(),
  },
  (t) => [index('subjects_org_owner_idx').on(t.orgId, t.ownerId)],
);

export const chapters = pgTable(
  'chapters',
  {
    id: idPk('chp'),
    orgId: text()
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    subjectId: text()
      .notNull()
      .references(() => subjects.id, { onDelete: 'cascade' }),
    name: text().notNull(),
    position: integer().notNull().default(0),
    archivedAt: tstz(),
    ...timestamps(),
  },
  (t) => [index('chapters_subject_idx').on(t.subjectId, t.position)],
);

export const topics = pgTable(
  'topics',
  {
    id: idPk('top'),
    orgId: text()
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    subjectId: text()
      .notNull()
      .references(() => subjects.id, { onDelete: 'cascade' }),
    chapterId: text()
      .notNull()
      .references(() => chapters.id, { onDelete: 'cascade' }),
    name: text().notNull(),
    description: text(),
    position: integer().notNull().default(0),
    archivedAt: tstz(),
    ...timestamps(),
  },
  (t) => [
    index('topics_chapter_idx').on(t.chapterId, t.position),
    index('topics_subject_idx').on(t.subjectId),
  ],
);

/** Which subjects a batch studies (many-to-many). */
export const batchSubjects = pgTable(
  'batch_subjects',
  {
    batchId: text()
      .notNull()
      .references(() => batches.id, { onDelete: 'cascade' }),
    subjectId: text()
      .notNull()
      .references(() => subjects.id, { onDelete: 'cascade' }),
    orgId: text()
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.batchId, t.subjectId] }),
    index('batch_subjects_subject_idx').on(t.subjectId),
  ],
);
