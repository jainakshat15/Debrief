import { sql } from 'drizzle-orm';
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
import { notifications } from './ops';
import { organizations } from './orgs';
import { transcriptSegments } from './recordings';
import { newId } from '../../lib/ids';
import { createdAt, idPk, timestamps, tstz } from './_shared';

/**
 * Features `messaging` (conversations, members, messages), `notifications` (preferences, settings) and `class_qa`
 * (class_questions, replies — owned by the recording agent).
 */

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
    /**
     * The teacher whose features gate this conversation (the teacher in a direct chat, the batch's teacher in a batch
     * chat). Messaging is on for the conversation when it is effective for this teacher (student side for students).
     */
    teacherId: text().references(() => users.id, { onDelete: 'cascade' }),
    /** Batch chats only: when true, only teachers can post (students read). */
    announcementOnly: boolean().notNull().default(false),
    createdById: text().references(() => users.id, { onDelete: 'set null' }),
    lastMessageAt: tstz(),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex('conversations_direct_uq').on(t.orgId, t.directKey),
    uniqueIndex('conversations_class_uq').on(t.classId),
    uniqueIndex('conversations_batch_teacher_uq')
      .on(t.batchId, t.teacherId)
      .where(sql`${t.kind} = 'batch'`),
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
    /** Attached files (`files.id`, feature `messaging`). */
    fileIds: text()
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    /** Optional link to something in Debrief the message is about. */
    refType: text().$type<MessageRefType>(),
    refId: text(),
    editedAt: tstz(),
    deletedAt: tstz(),
    /** Who removed it (the author, or the batch teacher moderating). */
    deletedById: text().references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
  },
  (t) => [
    index('messages_conversation_idx').on(t.conversationId, t.createdAt),
    index('messages_author_created_idx').on(t.authorId, t.createdAt),
  ],
);

export const MESSAGE_REF_TYPES = ['class', 'content', 'assignment'] as const;
export type MessageRefType = (typeof MESSAGE_REF_TYPES)[number];

// ---------------------------------------------------------------- notification preferences (feature `notifications`)

/**
 * Per-user, per-type delivery choices. `type` is a notification type ("assignments.submitted") or a feature key
 * ("assignments") to cover every type of that feature. Missing rows = the type's defaults.
 */
export const notificationPreferences = pgTable(
  'notification_preferences',
  {
    userId: text()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    type: text().notNull(),
    inApp: boolean().notNull().default(true),
    email: boolean().notNull().default(false),
    ...timestamps(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.type] })],
);

/** Per-user notification settings (one row per user; missing = defaults). */
export const notificationSettings = pgTable('notification_settings', {
  userId: text()
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  /** One email a day with everything unread that wasn't emailed already. */
  dailyDigest: boolean().notNull().default(true),
  lastDigestAt: tstz(),
  ...timestamps(),
});

/** Notifications the user dismissed ("Dismiss" on the notifications page; "Show them again" clears these). */
export const notificationDismissals = pgTable(
  'notification_dismissals',
  {
    userId: text()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    notificationId: text()
      .notNull()
      .references(() => notifications.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.notificationId] })],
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

export const TRANSCRIPT_COMMENT_AUTHOR_ROLES = ['teacher', 'student'] as const;
export type TranscriptCommentAuthorRole = (typeof TRANSCRIPT_COMMENT_AUTHOR_ROLES)[number];

/**
 * class_qa: a comment on one transcript line. Comments on the same line form a thread that everyone who can see the
 * class's shared summary reads (the teacher + students of the audience batches), as in the prototype. `tcm_…` ids
 * (no prefix in the platform id registry yet).
 */
export const transcriptComments = pgTable(
  'transcript_comments',
  {
    id: text()
      .primaryKey()
      .$defaultFn(() => `tcm_${newId('cq').slice(3)}`),
    orgId: text()
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    classId: text()
      .notNull()
      .references(() => classes.id, { onDelete: 'cascade' }),
    segmentId: text()
      .notNull()
      .references(() => transcriptSegments.id, { onDelete: 'cascade' }),
    /** Copy of the line's start (timeline markers without a join). */
    atSec: real().notNull(),
    authorId: text().references(() => users.id, { onDelete: 'set null' }),
    authorRole: text().$type<TranscriptCommentAuthorRole>().notNull(),
    /** Roster id when a student wrote it. */
    studentId: text().references(() => students.id, { onDelete: 'set null' }),
    body: text().notNull(),
    ...timestamps(),
  },
  (t) => [
    index('transcript_comments_class_idx').on(t.classId, t.atSec),
    index('transcript_comments_segment_idx').on(t.segmentId),
  ],
);
