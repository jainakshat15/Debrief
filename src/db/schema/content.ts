import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { users } from './auth';
import { batches, students } from './batches';
import { classes } from './classes';
import { organizations } from './orgs';
import { files } from './ops';
import { chapters, subjects, topics } from './syllabus';
import { classTopics } from './summaries';
import { audienceKindEnum, difficultyEnum, idPk, timestamps, tstz } from './_shared';

/**
 * Features `content_library` (folders, content_items, content_shares), `quizzes` (quizzes, quiz_questions),
 * `ai_content` (generation metadata on items) and `difficulty` (difficulty columns).
 */

export const contentFolders = pgTable(
  'content_folders',
  {
    id: idPk('fld'),
    orgId: text()
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    ownerId: text()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    parentId: text().references((): AnyPgColumn => contentFolders.id, { onDelete: 'cascade' }),
    name: text().notNull(),
    position: integer().notNull().default(0),
    ...timestamps(),
  },
  (t) => [index('content_folders_org_owner_idx').on(t.orgId, t.ownerId)],
);

export const CONTENT_TYPES = ['notes', 'flashcards', 'practice', 'file', 'quiz'] as const;
export type ContentType = (typeof CONTENT_TYPES)[number];
export const contentTypeEnum = pgEnum('content_type', CONTENT_TYPES);

export const CONTENT_SOURCES = ['ai', 'upload', 'manual'] as const;
export type ContentSource = (typeof CONTENT_SOURCES)[number];
export const contentSourceEnum = pgEnum('content_source', CONTENT_SOURCES);

export const CONTENT_STATUSES = ['draft', 'ready', 'archived'] as const;
export type ContentStatus = (typeof CONTENT_STATUSES)[number];
export const contentStatusEnum = pgEnum('content_status', CONTENT_STATUSES);

/** Pre-class material vs post-class material. */
export const CONTENT_PHASES = ['pre', 'post'] as const;
export const contentPhaseEnum = pgEnum('content_phase', CONTENT_PHASES);

/** Type-specific body. Quizzes keep questions in quiz_questions; their body is empty. */
export type ContentBody =
  | { type: 'notes'; sections: { heading: string; body: string }[] }
  | { type: 'flashcards'; cards: { front: string; back: string; topicId?: string | null }[] }
  | { type: 'practice'; problems: { prompt: string; hint?: string; solution?: string }[] }
  | { type: 'file'; note?: string; kind?: string }
  | { type: 'quiz' };

export interface ContentGeneration {
  model?: string;
  tier?: string;
  /** Refine prompts in order ("make it harder"). */
  history: { at: string; prompt: string }[];
  /** Topic weightage used for generation (topicId → weight). */
  weights?: Record<string, number>;
}

export const contentItems = pgTable(
  'content_items',
  {
    id: idPk('cnt'),
    orgId: text()
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    ownerId: text()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    type: contentTypeEnum().notNull(),
    source: contentSourceEnum().notNull().default('manual'),
    status: contentStatusEnum().notNull().default('draft'),
    title: text().notNull(),
    description: text(),
    /** Class the item was made from / belongs to (null = library only). */
    classId: text().references(() => classes.id, { onDelete: 'set null' }),
    phase: contentPhaseEnum(),
    folderId: text().references(() => contentFolders.id, { onDelete: 'set null' }),
    subjectId: text().references(() => subjects.id, { onDelete: 'set null' }),
    chapterId: text().references(() => chapters.id, { onDelete: 'set null' }),
    topicIds: text()
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    classTopicIds: text()
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    difficulty: difficultyEnum(),
    fileId: text().references(() => files.id, { onDelete: 'set null' }),
    body: jsonb().$type<ContentBody>(),
    generation: jsonb().$type<ContentGeneration>(),
    edited: boolean().notNull().default(false),
    ...timestamps(),
  },
  (t) => [
    index('content_items_org_owner_idx').on(t.orgId, t.ownerId),
    index('content_items_class_idx').on(t.classId),
    index('content_items_folder_idx').on(t.folderId),
  ],
);

export const QUIZ_TIMER_MODES = ['none', 'quiz', 'question'] as const;
export type QuizTimerMode = (typeof QUIZ_TIMER_MODES)[number];
export const quizTimerModeEnum = pgEnum('quiz_timer_mode', QUIZ_TIMER_MODES);

export const QUIZ_RESULT_VISIBILITY = ['immediately', 'after_due', 'never'] as const;
export const quizResultVisibilityEnum = pgEnum('quiz_result_visibility', QUIZ_RESULT_VISIBILITY);

/** Quiz settings, 1:1 with a content item of type `quiz`. */
export const quizzes = pgTable(
  'quizzes',
  {
    id: idPk('qz'),
    orgId: text()
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    contentItemId: text()
      .notNull()
      .references(() => contentItems.id, { onDelete: 'cascade' }),
    timerMode: quizTimerModeEnum().notNull().default('none'),
    /** Whole-quiz timer (timerMode = quiz). */
    quizMinutes: integer().notNull().default(10),
    /** Default per-question timer (timerMode = question); a question's own timeLimitSec overrides it. */
    perQuestionSec: integer().notNull().default(45),
    shuffleQuestions: boolean().notNull().default(false),
    shuffleOptions: boolean().notNull().default(false),
    /** 0 = unlimited. */
    attemptsAllowed: integer().notNull().default(1),
    showResults: quizResultVisibilityEnum().notNull().default('immediately'),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex('quizzes_content_item_uq').on(t.contentItemId),
    check('quizzes_attempts_nonneg', sql`${t.attemptsAllowed} >= 0`),
  ],
);

export const QUESTION_KINDS = ['single', 'multi', 'true_false', 'short'] as const;
export type QuestionKind = (typeof QUESTION_KINDS)[number];
export const questionKindEnum = pgEnum('question_kind', QUESTION_KINDS);

export const quizQuestions = pgTable(
  'quiz_questions',
  {
    id: idPk('qq'),
    orgId: text()
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    quizId: text()
      .notNull()
      .references(() => quizzes.id, { onDelete: 'cascade' }),
    position: integer().notNull().default(0),
    kind: questionKindEnum().notNull(),
    prompt: text().notNull(),
    options: text()
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    /** Correct option indexes (single/true_false: one; multi: several, compared as a set). */
    correctIndexes: integer()
      .array()
      .notNull()
      .default(sql`'{}'::integer[]`),
    /** Accepted answers for short questions (compared trimmed, lower-cased, spaces collapsed). */
    acceptedAnswers: text()
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    explanation: text(),
    hint: text(),
    marks: integer().notNull().default(1),
    /** Per-question timer override. */
    timeLimitSec: integer(),
    difficulty: difficultyEnum(),
    topicId: text().references(() => topics.id, { onDelete: 'set null' }),
    classTopicId: text().references(() => classTopics.id, { onDelete: 'set null' }),
    ...timestamps(),
  },
  (t) => [index('quiz_questions_quiz_idx').on(t.quizId, t.position)],
);

/**
 * Sharing: a content item shared with a whole batch or with one student (one row per target).
 * Optional due date and marks for graded items (quizzes, practice).
 */
export const contentShares = pgTable(
  'content_shares',
  {
    id: idPk('shr'),
    orgId: text()
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    contentItemId: text()
      .notNull()
      .references(() => contentItems.id, { onDelete: 'cascade' }),
    audienceKind: audienceKindEnum().notNull(),
    batchId: text().references(() => batches.id, { onDelete: 'cascade' }),
    studentId: text().references(() => students.id, { onDelete: 'cascade' }),
    /** Class context of the share (shown on that class page). */
    classId: text().references(() => classes.id, { onDelete: 'set null' }),
    sharedById: text()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    message: text(),
    dueAt: tstz(),
    marks: integer(),
    revokedAt: tstz(),
    ...timestamps(),
  },
  (t) => [
    index('content_shares_item_idx').on(t.contentItemId),
    index('content_shares_batch_idx').on(t.batchId),
    index('content_shares_student_idx').on(t.studentId),
    check(
      'content_shares_one_target',
      sql`(${t.audienceKind} = 'batch' and ${t.batchId} is not null and ${t.studentId} is null) or (${t.audienceKind} = 'student' and ${t.studentId} is not null and ${t.batchId} is null)`,
    ),
  ],
);
