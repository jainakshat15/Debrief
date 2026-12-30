import { index, integer, jsonb, pgEnum, pgTable, text } from 'drizzle-orm/pg-core';
import { users } from './auth';
import { organizations } from './orgs';
import { createdAt, idPk, timestamps, tstz } from './_shared';

/** Feature `assistant`: chat threads, messages and confirm-before-act actions. */

export const assistantThreads = pgTable(
  'assistant_threads',
  {
    id: idPk('ath'),
    orgId: text()
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    userId: text()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    title: text(),
    archivedAt: tstz(),
    ...timestamps(),
  },
  (t) => [index('assistant_threads_user_idx').on(t.userId, t.orgId, t.updatedAt)],
);

export const ASSISTANT_MESSAGE_ROLES = ['user', 'assistant', 'tool', 'system'] as const;
export type AssistantMessageRole = (typeof ASSISTANT_MESSAGE_ROLES)[number];
export const assistantMessageRoleEnum = pgEnum('assistant_message_role', ASSISTANT_MESSAGE_ROLES);

export interface StoredToolCall {
  id: string;
  name: string;
  arguments: string;
  /** What the company needs back with the call (see `AiToolCall.extra`). */
  extra?: Record<string, unknown>;
}

export const assistantMessages = pgTable(
  'assistant_messages',
  {
    id: idPk('amg'),
    orgId: text()
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    threadId: text()
      .notNull()
      .references(() => assistantThreads.id, { onDelete: 'cascade' }),
    role: assistantMessageRoleEnum().notNull(),
    content: text().notNull().default(''),
    toolCalls: jsonb().$type<StoredToolCall[]>(),
    toolCallId: text(),
    model: text(),
    promptTokens: integer(),
    completionTokens: integer(),
    createdAt: createdAt(),
  },
  (t) => [index('assistant_messages_thread_idx').on(t.threadId, t.createdAt)],
);

export const ASSISTANT_ACTION_STATUSES = ['proposed', 'confirmed', 'done', 'cancelled', 'failed'] as const;
export type AssistantActionStatus = (typeof ASSISTANT_ACTION_STATUSES)[number];
export const assistantActionStatusEnum = pgEnum('assistant_action_status', ASSISTANT_ACTION_STATUSES);

/** An action tool call the assistant proposed; runs only after the user confirms. */
export const assistantActions = pgTable(
  'assistant_actions',
  {
    id: idPk('aac'),
    orgId: text()
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    threadId: text()
      .notNull()
      .references(() => assistantThreads.id, { onDelete: 'cascade' }),
    messageId: text().references(() => assistantMessages.id, { onDelete: 'set null' }),
    userId: text()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    feature: text().notNull(),
    tool: text().notNull(),
    /** The model's tool call id, so the thread history can report the action's latest status back to the model. */
    toolCallId: text(),
    /** Human-readable summary shown in the confirm card. */
    summary: text().notNull(),
    input: jsonb().$type<unknown>().notNull(),
    status: assistantActionStatusEnum().notNull().default('proposed'),
    result: jsonb().$type<unknown>(),
    error: text(),
    confirmedAt: tstz(),
    completedAt: tstz(),
    ...timestamps(),
  },
  (t) => [
    index('assistant_actions_thread_idx').on(t.threadId),
    index('assistant_actions_user_status_idx').on(t.userId, t.status),
  ],
);
