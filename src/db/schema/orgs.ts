import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { users } from './auth';
import { batches } from './batches';
import { idPk, meetingPlatformEnum, timestamps, tstz } from './_shared';

/** Workspaces: every teacher gets a personal one; institutes are shared. */
export const ORG_TYPES = ['personal', 'institute'] as const;
export type OrgType = (typeof ORG_TYPES)[number];
export const orgTypeEnum = pgEnum('org_type', ORG_TYPES);

export const ORG_STATUSES = ['active', 'onboarding', 'suspended'] as const;
export type OrgStatus = (typeof ORG_STATUSES)[number];
export const orgStatusEnum = pgEnum('org_status', ORG_STATUSES);

export const MEMBERSHIP_ROLES = ['owner', 'admin', 'teacher', 'student'] as const;
export type MembershipRole = (typeof MEMBERSHIP_ROLES)[number];
export const membershipRoleEnum = pgEnum('membership_role', MEMBERSHIP_ROLES);

export const MEMBERSHIP_STATUSES = ['active', 'suspended'] as const;
export type MembershipStatus = (typeof MEMBERSHIP_STATUSES)[number];
export const membershipStatusEnum = pgEnum('membership_status', MEMBERSHIP_STATUSES);

export const INVITE_KINDS = ['workspace', 'batch'] as const;
export type InviteKind = (typeof INVITE_KINDS)[number];
export const inviteKindEnum = pgEnum('invite_kind', INVITE_KINDS);

/** Workspace-level settings (from the prototype's client record). */
export interface OrgSettings {
  /** Display name of the recording bot in meetings. */
  botName?: string;
  /** Content language, e.g. "English", "British English". */
  language?: string;
  /** Days to keep recordings (90/180/365). */
  retentionDays?: number;
  /** "Institution brief" AI context layer written by the platform admin. */
  platformContext?: string;
  /** School-wide AI context layer written by the institute. */
  orgContext?: string;
  /** Institute kind label ("Coaching institute", "K-12 school", "Test prep"). */
  kind?: string;
  /** Usage quotas. */
  limits?: { recordingMinutesPerMonth?: number; aiCreditsPerMonth?: number };
}

export const organizations = pgTable(
  'organizations',
  {
    id: idPk('org'),
    type: orgTypeEnum().notNull(),
    name: text().notNull(),
    slug: text().notNull(),
    ownerId: text()
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    status: orgStatusEnum().notNull().default('active'),
    /** Brand accent (hex) used by the design system's runtime accent. */
    brandColor: text(),
    logoFileId: text(),
    domain: text(),
    timeZone: text().notNull().default('Asia/Kolkata'),
    /** Highest AI tier teachers may use in this workspace (null = no cap). */
    aiMaxTier: text(),
    settings: jsonb().$type<OrgSettings>().notNull().default({}),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex('organizations_slug_uq').on(t.slug),
    index('organizations_owner_idx').on(t.ownerId),
    // A teacher has exactly one personal workspace.
    uniqueIndex('organizations_personal_owner_uq')
      .on(t.ownerId)
      .where(sql`${t.type} = 'personal'`),
  ],
);

/** (orgId, userId, role) — one row per role a person holds in a workspace. */
export const memberships = pgTable(
  'memberships',
  {
    id: idPk('mem'),
    orgId: text()
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    userId: text()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    role: membershipRoleEnum().notNull(),
    status: membershipStatusEnum().notNull().default('active'),
    invitedById: text().references(() => users.id, { onDelete: 'set null' }),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex('memberships_org_user_role_uq').on(t.orgId, t.userId, t.role),
    index('memberships_user_idx').on(t.userId),
    index('memberships_org_role_idx').on(t.orgId, t.role),
  ],
);

/**
 * Invitations. `workspace` invites add a teacher/admin to an institute; `batch` invites add a student to a batch
 * (and so to the batch's workspace). Email invites carry `email`; link invites have none and may allow many uses.
 * Only a hash of the token is stored.
 */
export const invites = pgTable(
  'invites',
  {
    id: idPk('inv'),
    orgId: text()
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    kind: inviteKindEnum().notNull(),
    role: membershipRoleEnum().notNull(),
    email: text(),
    /** For batch invites. */
    batchId: text().references((): AnyPgColumn => batches.id, { onDelete: 'cascade' }),
    tokenHash: text().notNull(),
    invitedById: text()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    message: text(),
    /** null = unlimited (link invites). */
    maxUses: integer(),
    useCount: integer().notNull().default(0),
    expiresAt: tstz().notNull(),
    acceptedAt: tstz(),
    acceptedById: text().references(() => users.id, { onDelete: 'set null' }),
    revokedAt: tstz(),
    lastSentAt: tstz(),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex('invites_token_hash_uq').on(t.tokenHash),
    index('invites_org_idx').on(t.orgId),
    index('invites_batch_idx').on(t.batchId),
    index('invites_email_idx').on(t.email),
  ],
);

/** Teacher preferences and the teacher-level AI context (prototype `admin.profile`). */
export const teacherProfiles = pgTable('teacher_profiles', {
  userId: text()
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  title: text(),
  subjectLabel: text(),
  exams: text()
    .array()
    .notNull()
    .default(sql`'{}'::text[]`),
  institutionKind: text(),
  teachingStyle: text()
    .array()
    .notNull()
    .default(sql`'{}'::text[]`),
  emphasis: text()
    .array()
    .notNull()
    .default(sql`'{}'::text[]`),
  tone: text().notNull().default('Encouraging'),
  language: text().notNull().default('English'),
  defaultMeetingPlatform: meetingPlatformEnum().notNull().default('google_meet'),
  /** Content types the AI creates by default after a class ("quiz", "flashcards", "notes"…). */
  defaultContentTypes: text()
    .array()
    .notNull()
    .default(sql`'{quiz,flashcards,notes}'::text[]`),
  /** AI tier key (see ai_tiers / lib/ai/tiers.ts). */
  aiTier: text().notNull().default('standard'),
  /** Teacher-level AI context layer. */
  aiContext: text(),
  /** Saved onboarding answers while the teacher goes through setup. */
  onboardingDraft: jsonb().$type<Record<string, unknown>>(),
  onboardedAt: tstz(),
  /**
   * Workspace the teacher last switched to. Used when the `debrief_ws` cookie is missing (new device or session)
   * so they open where they left off. Validated against memberships on read.
   */
  lastActiveOrgId: text().references(() => organizations.id, { onDelete: 'set null' }),
  ...timestamps(),
});

/** Global student profile (one per user). Per-workspace roster rows live in `students` (batches.ts). */
export const studentProfiles = pgTable('student_profiles', {
  userId: text()
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  phone: text(),
  guardianName: text(),
  guardianEmail: text(),
  ...timestamps(),
});
