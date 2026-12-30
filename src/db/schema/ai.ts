import { sql } from 'drizzle-orm';
import { boolean, index, integer, jsonb, pgTable, primaryKey, text, uniqueIndex } from 'drizzle-orm/pg-core';
import { users } from './auth';
import { createdAt, idPk, timestamps, tstz } from './_shared';

/**
 * A teacher's own AI: one row per cloud company they gave a key for (`secretEnc`, encrypted with `@/lib/crypto`), and
 * `local` for a model on their computer. At most one is `active`; that one runs every AI feature for the teacher.
 */
export const aiConnections = pgTable(
  'ai_connections',
  {
    userId: text()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** A key of `CLOUD_PROVIDERS`, or `local`. */
    provider: text().notNull(),
    active: boolean().notNull().default(false),
    /** When it was last chosen as the one in use. */
    activatedAt: tstz(),
    /** The company's model id; for `local` the app's model id or the Ollama tag. */
    model: text().notNull(),
    secretEnc: text(),
    /** Last characters of the key, so the teacher recognises it. */
    secretHint: text(),
    /** `local` only: the app's own engine or Ollama. */
    runtime: text().$type<'builtin' | 'ollama'>(),
    /** `local` only: the name shown to the teacher. */
    label: text(),
    /** `local` only: how much the model reads at once. */
    contextTokens: integer(),
    /** `local` only: when the desktop app last asked for work. */
    lastSeenAt: tstz(),
    /** Why the last call failed when the teacher has to act (key refused, no credit). */
    problem: text(),
    ...timestamps(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.provider] }),
    uniqueIndex('ai_connections_one_active_uq')
      .on(t.userId)
      .where(sql`${t.active}`),
  ],
);

export const AI_LOCAL_STATUSES = ['pending', 'running', 'done', 'failed'] as const;

/**
 * Questions for a model on the teacher's own computer. The desktop app picks them up, asks the model and sends the
 * answer back. Rows hold class text, so they are deleted when read and never kept longer than `expiresAt`.
 */
export const aiLocalRequests = pgTable(
  'ai_local_requests',
  {
    id: idPk('alr'),
    userId: text()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** Same question of the same job (or the same person, outside jobs): the answer is reused, not asked twice. */
    key: text().notNull(),
    jobId: text(),
    /** What the app sends to the model on 127.0.0.1. */
    path: text().notNull(),
    body: jsonb().$type<Record<string, unknown>>().notNull(),
    status: text().$type<(typeof AI_LOCAL_STATUSES)[number]>().notNull().default('pending'),
    /** The model's raw answer so far. */
    answer: text().notNull().default(''),
    error: text(),
    tries: integer().notNull().default(0),
    heartbeatAt: tstz(),
    /** A job read the answer before (it starts over after each one): counted as used once. */
    readAt: tstz(),
    expiresAt: tstz().notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('ai_local_requests_key_uq').on(t.key),
    index('ai_local_requests_user_idx').on(t.userId, t.status),
    index('ai_local_requests_job_idx').on(t.jobId),
  ],
);
