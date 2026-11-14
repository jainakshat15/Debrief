import {
  type AnyPgColumn,
  boolean,
  index,
  pgEnum,
  pgTable,
  primaryKey,
  real,
  text,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { users } from './auth';
import { batches, students } from './batches';
import { classes } from './classes';
import { organizations } from './orgs';
import { createdAt, idPk, timestamps, tstz } from './_shared';

/** Features `messaging` (conversations, members, messages) and `class_qa` (class_questions, replies). */

export const CONVERSATION_KINDS = ['direct', 'group', 'batch', 'class'] as const;
export type ConversationKind = (typeof CONVERSATION_KINDS)[number];
export const conversationKindEnum = pgEnum('conversation_kind', CONVERSATION_KINDS);

export const conversations = pgTable(
  'conversations',
  {
    id: idPk('cnv'),
    orgId: text()
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    kind: conversationKindEnum().notNull(),
    name: text(),
    batchId: text().references(() => batches.id, { onDelete: 'cascade' }),
    classId: text().references(() => classes.id, { onDelete: 'cascade' }),
    /** For direct chats: the two user ids sorted and joined with ":" — unique per workspace. */
    directKey: text(),
    createdById: text().references(() => users.id, { onDelete: 'set null' }),
    lastMessageAt: tstz(),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex('conversations_direct_uq').on(t.orgId, t.directKey),
    uniqueIndex('conversations_class_uq').on(t.classId),
    index('conversations_org_last_idx').on(t.orgId, t.lastMessageAt),
  ],
);

export const CONVERSATION_MEMBER_ROLES = ['teacher', 'student'] as const;
export const conversationMemberRoleEnum = pgEnum('conversation_member_role', CONVERSATION_MEMBER_ROLES);

export const conversationMembers = pgTable(
  'conversation_members',
  {
    conversationId: text()
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    userId: text()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    orgId: text()
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    role: conversationMemberRoleEnum().notNull(),
    lastReadAt: tstz(),
    mutedAt: tstz(),
    archivedAt: tstz(),
    joinedAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.conversationId, t.userId] }),
    index('conversation_members_user_idx').on(t.userId, t.orgId),
  ],
);

export const messages = pgTable(
  'messages',
  {
    id: idPk('msg'),
    orgId: text()
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    conversationId: text()
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    authorId: text().references(() => users.id, { onDelete: 'set null' }),
    body: text().notNull(),
    /** "Ask about 12:34": a moment in a class recording. */
    momentClassId: text().references(() => classes.id, { onDelete: 'set null' }),
    atSeconds: real(),
    editedAt: tstz(),
    deletedAt: tstz(),
    createdAt: createdAt(),
  },
  (t) => [index('messages_conversation_idx').on(t.conversationId, t.createdAt)],
);

export const CLASS_QUESTION_STATUSES = ['open', 'answered', 'resolved'] as const;
export type ClassQuestionStatus = (typeof CLASS_QUESTION_STATUSES)[number];
export const classQuestionStatusEnum = pgEnum('class_question_status', CLASS_QUESTION_STATUSES);

/** A student's question about a moment in the class recording. */
export const classQuestions = pgTable(
  'class_questions',
  {
    id: idPk('cq'),
    orgId: text()
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    classId: text()
      .notNull()
      .references(() => classes.id, { onDelete: 'cascade' }),
    studentId: text().references(() => students.id, { onDelete: 'set null' }),
    authorId: text().references(() => users.id, { onDelete: 'set null' }),
    atSeconds: real(),
    text: text().notNull(),
    status: classQuestionStatusEnum().notNull().default('open'),
    /** Visible to the whole class or only to the teacher. */
    visibleToClass: boolean().notNull().default(true),
    resolvedAt: tstz(),
    /** class_qa: the class topic (summaries' class_topics.id) the question is about, if any. */
    classTopicId: text(),
    /** class_qa: AI-suggested answer from the transcript around the moment (the teacher edits it before sending). */
    aiSuggestion: text(),
    answeredAt: tstz(),
    ...timestamps(),
  },
  (t) => [
    index('class_questions_class_idx').on(t.classId, t.atSeconds),
    index('class_questions_org_status_idx').on(t.orgId, t.status),
  ],
);

export const classQuestionReplies = pgTable(
  'class_question_replies',
  {
    id: idPk('cqr'),
    orgId: text()
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    questionId: text()
      .notNull()
      .references((): AnyPgColumn => classQuestions.id, { onDelete: 'cascade' }),
    authorId: text().references(() => users.id, { onDelete: 'set null' }),
    body: text().notNull(),
    accepted: boolean().notNull().default(false),
    ...timestamps(),
  },
  (t) => [index('class_question_replies_question_idx').on(t.questionId)],
);
