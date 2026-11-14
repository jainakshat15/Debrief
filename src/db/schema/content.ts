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
  real,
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

export const CONTENT_TYPES = [
  'notes',
  'flashcards',
  'practice',
  'cheatsheet',
  'case_study',
  'file',
  'link',
  'quiz',
] as const;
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

/** A titled block of Markdown (notes, cheat sheets, case studies). Rendered with the safe Markdown component. */
export interface ContentSection {
  heading: string;
  body: string;
}

/** Type-specific body. Quizzes keep questions in quiz_questions; their body is `{ type: 'quiz' }`. */
export type ContentBody =
  | { type: 'notes'; sections: ContentSection[] }
  | { type: 'cheatsheet'; sections: ContentSection[] }
  | { type: 'case_study'; sections: ContentSection[] }
  | { type: 'flashcards'; cards: { front: string; back: string; topicId?: string | null }[] }
  | { type: 'practice'; problems: { prompt: string; hint?: string; solution?: string }[] }
  | { type: 'file'; note?: string; kind?: string }
  | { type: 'link'; url: string; note?: string }
  | { type: 'quiz' };

/** `skipped`: the job found `ai_content` (or `quizzes` for a quiz) turned off before it started writing. */
export const GENERATION_STATES = ['queued', 'running', 'done', 'failed', 'skipped'] as const;
export type GenerationState = (typeof GENERATION_STATES)[number];

/** What the teacher asked the AI for (kept so "Try again" and refine can re-run it). */
export interface ContentGenerationRequest {
  type: ContentType;
  source: 'class' | 'topic' | 'text';
  classId?: string | null;
  topicIds?: string[];
  text?: string | null;
  count: number;
  questionKinds?: string[];
  difficulty?: 'easy' | 'medium' | 'hard' | 'mixed' | null;
  tone?: string | null;
  instructions?: string | null;
}

export interface ContentGeneration {
  model?: string;
  tier?: string;
  /** Refine prompts in order ("make it harder"). */
  history: { at: string; prompt: string }[];
  /** Topic weightage used for generation (topicId -> weight). */
  weights?: Record<string, number>;
  /** Progress of an AI run (feature `ai_content`); absent for items that never ran through the AI. */
  state?: GenerationState;
  progress?: number;
  message?: string | null;
  error?: string | null;
  request?: ContentGenerationRequest;
  /** True when the AI's first answer was invalid and had to be repaired. */
  repaired?: boolean;
  startedAt?: string;
  finishedAt?: string;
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

/** `both` = a whole-quiz limit and per-question limits at the same time. */
export const QUIZ_TIMER_MODES = ['none', 'quiz', 'question', 'both'] as const;
export type QuizTimerMode = (typeof QUIZ_TIMER_MODES)[number];
export const quizTimerModeEnum = pgEnum('quiz_timer_mode', QUIZ_TIMER_MODES);

/** When students see their score and the answers: right after submitting, after the quiz closes, or never. */
export const QUIZ_RESULT_VISIBILITY = ['immediately', 'after_due', 'never'] as const;
export type QuizResultVisibility = (typeof QUIZ_RESULT_VISIBILITY)[number];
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
    /** Instructions shown before starting. */
    instructions: text(),
    /** Pass mark in percent (null = no pass mark). */
    passMarkPct: integer(),
    /** Closed by the teacher: no new attempts, in-progress attempts are submitted. */
    closedAt: tstz(),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex('quizzes_content_item_uq').on(t.contentItemId),
    check('quizzes_attempts_nonneg', sql`${t.attemptsAllowed} >= 0`),
    check(
      'quizzes_pass_mark_range',
      sql`${t.passMarkPct} is null or (${t.passMarkPct} >= 0 and ${t.passMarkPct} <= 100)`,
    ),
  ],
);

/** `long` answers are graded by the teacher (manual grading queue); every other kind is auto-graded. */
export const QUESTION_KINDS = ['single', 'multi', 'true_false', 'short', 'numeric', 'long'] as const;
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
    /** Numeric questions: the answer and the allowed absolute difference. */
    numericAnswer: real(),
    tolerance: real().notNull().default(0),
    /** Optional section heading the question sits under ("Part A"). */
    section: text(),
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
    /** Not visible to students before this time (null = straight away). */
    opensAt: tstz(),
    /** Close date: quizzes stop accepting attempts after it. */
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
