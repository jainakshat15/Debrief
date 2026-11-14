import { sql } from 'drizzle-orm';
import { boolean, index, integer, jsonb, pgEnum, pgTable, real, text, uniqueIndex } from 'drizzle-orm/pg-core';
import { users } from './auth';
import { students } from './batches';
import { classes } from './classes';
import { organizations } from './orgs';
import { topics } from './syllabus';
import { newId } from '../../lib/ids';
import { authorSourceEnum, idPk, timestamps, tstz } from './_shared';

/** Feature `summaries`: class summary, detected topics (timeline), key moments, concepts and action items. */

export const SUMMARY_STATUSES = ['pending', 'generating', 'ready', 'failed'] as const;
export type SummaryStatus = (typeof SUMMARY_STATUSES)[number];
export const summaryStatusEnum = pgEnum('summary_status', SUMMARY_STATUSES);

export const classSummaries = pgTable(
  'class_summaries',
  {
    id: idPk('sum'),
    orgId: text()
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    classId: text()
      .notNull()
      .references(() => classes.id, { onDelete: 'cascade' }),
    status: summaryStatusEnum().notNull().default('pending'),
    tldr: text(),
    decisions: text()
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    nextPrep: text()
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    /** Which AI context layers were used ("lens"). */
    lens: text(),
    version: integer().notNull().default(1),
    model: text(),
    tier: text(),
    generatedAt: tstz(),
    editedAt: tstz(),
    error: text(),
    /** Shared with students (null = draft, only the teacher sees it). */
    publishedAt: tstz(),
    /** Batches that can see the published summary (empty = every batch of the class). */
    audienceBatchIds: text()
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    /** What is being (re)generated right now: 'all', 'tldr' or a class topic id. */
    generatingSection: text(),
    ...timestamps(),
  },
  (t) => [uniqueIndex('class_summaries_class_uq').on(t.classId)],
);

/** A snapshot of the summary before it was regenerated or edited ("Version history"). */
export interface SummarySnapshot {
  tldr: string | null;
  nextPrep: string[];
  topics: {
    title: string;
    startSec: number;
    endSec: number;
    summary: string | null;
    points: string[];
    examples: string[];
    signal: TopicSignal | null;
    teacherNote: string | null;
    topicId: string | null;
  }[];
  moments: { atSeconds: number; title: string | null; text: string }[];
}

export const classSummaryVersions = pgTable(
  'class_summary_versions',
  {
    // `smv_…` ids (the platform id registry has no prefix for versions yet; see docs/features/summaries.md).
    id: text()
      .primaryKey()
      .$defaultFn(() => `smv_${newId('sum').slice(4)}`),
    orgId: text()
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    classId: text()
      .notNull()
      .references(() => classes.id, { onDelete: 'cascade' }),
    version: integer().notNull(),
    /** Why this snapshot was taken: 'generated', 'edited', 'regenerated', 'restored'. */
    reason: text().notNull(),
    snapshot: jsonb().$type<SummarySnapshot>().notNull(),
    createdById: text().references(() => users.id, { onDelete: 'set null' }),
    ...timestamps(),
  },
  (t) => [uniqueIndex('class_summary_versions_class_version_uq').on(t.classId, t.version)],
);

/** How well the class understood a topic (teacher-only). */
export const TOPIC_SIGNALS = ['good', 'mixed', 'weak'] as const;
export type TopicSignal = (typeof TOPIC_SIGNALS)[number];
export const topicSignalEnum = pgEnum('topic_signal', TOPIC_SIGNALS);

/** A topic segment of the recording (the topic timeline). */
export const classTopics = pgTable(
  'class_topics',
  {
    id: idPk('ctp'),
    orgId: text()
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    classId: text()
      .notNull()
      .references(() => classes.id, { onDelete: 'cascade' }),
    /** Mapped curriculum topic (syllabus), if any. */
    topicId: text().references(() => topics.id, { onDelete: 'set null' }),
    title: text().notNull(),
    startSec: real().notNull().default(0),
    endSec: real().notNull().default(0),
    signal: topicSignalEnum(),
    /** Teacher-only note about understanding. */
    teacherNote: text(),
    summary: text(),
    points: text()
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    examples: text()
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    position: integer().notNull().default(0),
    source: authorSourceEnum().notNull().default('ai'),
    /** "Check AI's list": the teacher can exclude topics. */
    included: boolean().notNull().default(true),
    ...timestamps(),
  },
  (t) => [
    index('class_topics_class_idx').on(t.classId, t.position),
    index('class_topics_topic_idx').on(t.topicId),
  ],
);

export const MOMENT_KINDS = ['key', 'comment', 'highlight'] as const;
export type MomentKind = (typeof MOMENT_KINDS)[number];
export const momentKindEnum = pgEnum('moment_kind', MOMENT_KINDS);

/** Timestamped markers on the recording: AI key moments and comments on transcript lines. */
export const classMoments = pgTable(
  'class_moments',
  {
    id: idPk('mom'),
    orgId: text()
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    classId: text()
      .notNull()
      .references(() => classes.id, { onDelete: 'cascade' }),
    classTopicId: text().references(() => classTopics.id, { onDelete: 'set null' }),
    kind: momentKindEnum().notNull(),
    atSeconds: real().notNull(),
    title: text(),
    text: text().notNull(),
    authorId: text().references(() => users.id, { onDelete: 'set null' }),
    source: authorSourceEnum().notNull().default('ai'),
    ...timestamps(),
  },
  (t) => [index('class_moments_class_idx').on(t.classId, t.atSeconds)],
);

/** Key terms from the class; the AI draws quiz questions and flashcards from them. */
export const classConcepts = pgTable(
  'class_concepts',
  {
    id: idPk('cct'),
    orgId: text()
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    classId: text()
      .notNull()
      .references(() => classes.id, { onDelete: 'cascade' }),
    classTopicId: text().references(() => classTopics.id, { onDelete: 'set null' }),
    term: text().notNull(),
    definition: text().notNull(),
    ...timestamps(),
  },
  (t) => [index('class_concepts_class_idx').on(t.classId)],
);

export const ACTION_ITEM_AUDIENCES = ['teacher', 'student'] as const;
export const actionItemAudienceEnum = pgEnum('action_item_audience', ACTION_ITEM_AUDIENCES);

/** To-dos from the class: host to-dos and student action items. */
export const classActionItems = pgTable(
  'class_action_items',
  {
    id: idPk('act'),
    orgId: text()
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    classId: text()
      .notNull()
      .references(() => classes.id, { onDelete: 'cascade' }),
    audience: actionItemAudienceEnum().notNull(),
    /** For a student action item aimed at one student; null = everyone in the class. */
    studentId: text().references(() => students.id, { onDelete: 'cascade' }),
    text: text().notNull(),
    dueAt: tstz(),
    doneAt: tstz(),
    source: authorSourceEnum().notNull().default('ai'),
    position: integer().notNull().default(0),
    ...timestamps(),
  },
  (t) => [index('class_action_items_class_idx').on(t.classId)],
);
