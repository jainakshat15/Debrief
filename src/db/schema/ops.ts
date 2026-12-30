import { sql } from 'drizzle-orm';
import { bigint, index, integer, jsonb, pgEnum, pgTable, text, uniqueIndex } from 'drizzle-orm/pg-core';
import { users } from './auth';
import { organizations } from './orgs';
import { createdAt, idPk, timestamps, tstz } from './_shared';

// ---------------------------------------------------------------- jobs

export const JOB_STATUSES = [
  'queued',
  'running',
  'succeeded',
  'failed',
  'skipped',
  'dead',
  'cancelled',
] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];
export const jobStatusEnum = pgEnum('job_status', JOB_STATUSES);

/**
 * Postgres-backed job queue. Workers claim rows with `FOR UPDATE SKIP LOCKED`. `failed` = will retry at `runAt`;
 * `dead` = gave up after `maxAttempts`; `skipped` = the job's feature was off for the owning teacher.
 * `dedupeKey` makes enqueue idempotent (webhooks and retries can deliver twice).
 */
export const jobs = pgTable(
  'jobs',
  {
    id: idPk('job'),
    name: text().notNull(),
    payload: jsonb().$type<unknown>().notNull(),
    status: jobStatusEnum().notNull().default('queued'),
    runAt: tstz().notNull().defaultNow(),
    attempts: integer().notNull().default(0),
    maxAttempts: integer().notNull().default(5),
    dedupeKey: text(),
    feature: text(),
    orgId: text().references(() => organizations.id, { onDelete: 'cascade' }),
    teacherId: text().references(() => users.id, { onDelete: 'set null' }),
    /** Waits for this answer of a model on the teacher's computer (`ai_local_requests.id`); it wakes the job. */
    waitingFor: text(),
    lockedAt: tstz(),
    lockedBy: text(),
    lastError: text(),
    result: jsonb().$type<unknown>(),
    finishedAt: tstz(),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex('jobs_dedupe_key_uq').on(t.dedupeKey),
    index('jobs_claim_idx')
      .on(t.runAt)
      .where(sql`${t.status} in ('queued', 'failed')`),
    index('jobs_running_idx')
      .on(t.lockedAt)
      .where(sql`${t.status} = 'running'`),
    index('jobs_waiting_idx')
      .on(t.waitingFor)
      .where(sql`${t.waitingFor} is not null`),
    index('jobs_name_status_idx').on(t.name, t.status),
    index('jobs_org_idx').on(t.orgId),
    // Admin console: failed/dead jobs, newest first.
    index('jobs_status_updated_idx').on(t.status, t.updatedAt),
  ],
);

// ---------------------------------------------------------------- audit

export const auditLog = pgTable(
  'audit_log',
  {
    id: idPk('aud'),
    actorId: text().references(() => users.id, { onDelete: 'set null' }),
    orgId: text().references(() => organizations.id, { onDelete: 'set null' }),
    /** "<area>.<verb>", e.g. "feature.status_changed", "org.policy_updated". */
    action: text().notNull(),
    targetType: text().notNull(),
    targetId: text(),
    diff: jsonb().$type<Record<string, unknown>>(),
    requestId: text(),
    ip: text(),
    createdAt: createdAt(),
  },
  (t) => [
    index('audit_log_created_idx').on(t.createdAt),
    index('audit_log_org_idx').on(t.orgId, t.createdAt),
    index('audit_log_target_idx').on(t.targetType, t.targetId),
    // Admin console filters.
    index('audit_log_action_idx').on(t.action, t.createdAt),
    index('audit_log_actor_idx').on(t.actorId, t.createdAt),
  ],
);

// ---------------------------------------------------------------- usage

export const USAGE_ROLES = ['teacher', 'student', 'admin', 'system'] as const;
export type UsageRole = (typeof USAGE_ROLES)[number];
export const usageRoleEnum = pgEnum('usage_role', USAGE_ROLES);

/** Append-only product usage events (`<feature>.<verb>`) for the admin dashboard. */
export const usageEvents = pgTable(
  'usage_events',
  {
    id: idPk('evt'),
    event: text().notNull(),
    feature: text(),
    userId: text().references(() => users.id, { onDelete: 'set null' }),
    role: usageRoleEnum().notNull(),
    orgId: text().references(() => organizations.id, { onDelete: 'set null' }),
    /** The teacher this activity is attributed to (the teacher themself, or a student's teacher). */
    teacherId: text().references(() => users.id, { onDelete: 'set null' }),
    /** Numeric quantity (e.g. recording minutes); 1 by default. */
    quantity: integer().notNull().default(1),
    props: jsonb().$type<Record<string, unknown>>().notNull().default({}),
    createdAt: createdAt(),
  },
  (t) => [
    index('usage_events_created_idx').on(t.createdAt),
    index('usage_events_feature_idx').on(t.feature, t.createdAt),
    index('usage_events_org_idx').on(t.orgId, t.createdAt),
    index('usage_events_teacher_idx').on(t.teacherId, t.createdAt),
    index('usage_events_user_idx').on(t.userId, t.createdAt),
    // Admin console: counts by event name and per-teacher event breakdowns.
    index('usage_events_event_idx').on(t.event, t.createdAt),
    index('usage_events_teacher_event_idx').on(t.teacherId, t.event, t.createdAt),
  ],
);

export const AI_USAGE_STATUSES = ['ok', 'error'] as const;
export const aiUsageStatusEnum = pgEnum('ai_usage_status', AI_USAGE_STATUSES);

/** One row per LLM call: who, which feature, tier, model, tokens and cost (micro-USD from OpenRouter's usage). */
export const aiUsage = pgTable(
  'ai_usage',
  {
    id: idPk('aiu'),
    userId: text().references(() => users.id, { onDelete: 'set null' }),
    orgId: text().references(() => organizations.id, { onDelete: 'set null' }),
    teacherId: text().references(() => users.id, { onDelete: 'set null' }),
    feature: text().notNull(),
    /** Task name (fixture key for the fake provider), e.g. "summaries.class_summary". */
    task: text().notNull(),
    taskKind: text().notNull(),
    tier: text().notNull(),
    model: text().notNull(),
    provider: text().notNull(),
    promptTokens: integer().notNull().default(0),
    completionTokens: integer().notNull().default(0),
    totalTokens: integer().notNull().default(0),
    costMicroUsd: bigint({ mode: 'number' }).notNull().default(0),
    latencyMs: integer().notNull().default(0),
    status: aiUsageStatusEnum().notNull(),
    errorCode: text(),
    generationId: text(),
    createdAt: createdAt(),
  },
  (t) => [
    index('ai_usage_created_idx').on(t.createdAt),
    index('ai_usage_org_idx').on(t.orgId, t.createdAt),
    index('ai_usage_teacher_idx').on(t.teacherId, t.createdAt),
    index('ai_usage_feature_idx').on(t.feature, t.createdAt),
    // Admin console: spend by model.
    index('ai_usage_model_idx').on(t.model, t.createdAt),
  ],
);

// ---------------------------------------------------------------- notifications

export const notifications = pgTable(
  'notifications',
  {
    id: idPk('ntf'),
    userId: text()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    orgId: text().references(() => organizations.id, { onDelete: 'cascade' }),
    feature: text().notNull(),
    /** "<feature>.<event>", e.g. "assignments.submitted". */
    type: text().notNull(),
    title: text().notNull(),
    body: text(),
    href: text(),
    /** Optional structured data for one-click actions. */
    data: jsonb().$type<Record<string, unknown>>(),
    readAt: tstz(),
    emailedAt: tstz(),
    createdAt: createdAt(),
  },
  (t) => [
    index('notifications_user_idx').on(t.userId, t.createdAt),
    index('notifications_unread_idx')
      .on(t.userId)
      .where(sql`${t.readAt} is null`),
  ],
);

// ---------------------------------------------------------------- files

export const FILE_PURPOSES = [
  'recording',
  'submission',
  'content',
  'assignment',
  'avatar',
  'logo',
  'import',
  'plan',
  'other',
] as const;
export type FilePurpose = (typeof FILE_PURPOSES)[number];
export const filePurposeEnum = pgEnum('file_purpose', FILE_PURPOSES);

export const FILE_STATUSES = ['pending', 'ready', 'deleted'] as const;
export type FileStatus = (typeof FILE_STATUSES)[number];
export const fileStatusEnum = pgEnum('file_status', FILE_STATUSES);

/** Every stored object. `pending` until the upload is confirmed. */
export const files = pgTable(
  'files',
  {
    id: idPk('fil'),
    orgId: text().references(() => organizations.id, { onDelete: 'cascade' }),
    ownerId: text().references(() => users.id, { onDelete: 'set null' }),
    provider: text().notNull(),
    storageKey: text().notNull(),
    filename: text().notNull(),
    mimeType: text().notNull(),
    sizeBytes: bigint({ mode: 'number' }).notNull(),
    purpose: filePurposeEnum().notNull(),
    status: fileStatusEnum().notNull().default('pending'),
    /** Feature that owns the file (access checks use it). */
    feature: text(),
    checksumSha256: text(),
    deletedAt: tstz(),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex('files_storage_key_uq').on(t.storageKey),
    index('files_org_idx').on(t.orgId),
    index('files_owner_idx').on(t.ownerId),
  ],
);

// ---------------------------------------------------------------- webhooks

export const WEBHOOK_STATUSES = ['received', 'processed', 'ignored', 'failed'] as const;
export type WebhookStatus = (typeof WEBHOOK_STATUSES)[number];
export const webhookStatusEnum = pgEnum('webhook_status', WEBHOOK_STATUSES);

/** Raw inbound webhooks, stored once per (provider, externalId) so redeliveries are idempotent. */
export const webhookEvents = pgTable(
  'webhook_events',
  {
    id: idPk('whe'),
    provider: text().notNull(),
    externalId: text().notNull(),
    eventType: text().notNull(),
    payload: jsonb().$type<unknown>().notNull(),
    status: webhookStatusEnum().notNull().default('received'),
    orgId: text().references(() => organizations.id, { onDelete: 'set null' }),
    jobId: text(),
    error: text(),
    receivedAt: createdAt(),
    processedAt: tstz(),
  },
  (t) => [
    uniqueIndex('webhook_events_provider_external_uq').on(t.provider, t.externalId),
    index('webhook_events_received_idx').on(t.receivedAt),
    // Admin console: failed deliveries.
    index('webhook_events_status_idx').on(t.status, t.receivedAt),
  ],
);
