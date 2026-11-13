import { bigint, boolean, index, integer, pgEnum, pgTable, text, uniqueIndex } from 'drizzle-orm/pg-core';
import { idPk, timestamps, tstz } from './_shared';

/**
 * Better Auth tables (user, session, account, verification, rateLimit) mapped onto our naming.
 * Field names must match Better Auth's model fields; extra user fields are declared as `additionalFields`
 * in src/lib/auth/server.ts.
 */

export const PLATFORM_ROLES = ['admin'] as const;
export type PlatformRole = (typeof PLATFORM_ROLES)[number];
export const platformRoleEnum = pgEnum('platform_role', PLATFORM_ROLES);

export const users = pgTable(
  'users',
  {
    id: idPk('usr'),
    name: text().notNull(),
    email: text().notNull(),
    emailVerified: boolean().notNull().default(false),
    image: text(),
    platformRole: platformRoleEnum(),
    timeZone: text().notNull().default('Asia/Kolkata'),
    /** Set when the user finished onboarding (teacher or student). */
    onboardedAt: tstz(),
    /** Disabled accounts cannot sign in (admin action). */
    disabledAt: tstz(),
    lastSeenAt: tstz(),
    ...timestamps(),
  },
  (t) => [uniqueIndex('users_email_uq').on(t.email)],
);

export const sessions = pgTable(
  'sessions',
  {
    id: idPk('ses'),
    token: text().notNull(),
    userId: text()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    expiresAt: tstz().notNull(),
    ipAddress: text(),
    userAgent: text(),
    ...timestamps(),
  },
  (t) => [uniqueIndex('sessions_token_uq').on(t.token), index('sessions_user_idx').on(t.userId)],
);

export const accounts = pgTable(
  'accounts',
  {
    id: idPk('acc'),
    accountId: text().notNull(),
    providerId: text().notNull(),
    userId: text()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    accessToken: text(),
    refreshToken: text(),
    idToken: text(),
    accessTokenExpiresAt: tstz(),
    refreshTokenExpiresAt: tstz(),
    scope: text(),
    password: text(),
    ...timestamps(),
  },
  (t) => [
    index('accounts_user_idx').on(t.userId),
    uniqueIndex('accounts_provider_account_uq').on(t.providerId, t.accountId),
  ],
);

export const verifications = pgTable(
  'verifications',
  {
    id: idPk('ver'),
    identifier: text().notNull(),
    value: text().notNull(),
    expiresAt: tstz().notNull(),
    ...timestamps(),
  },
  (t) => [index('verifications_identifier_idx').on(t.identifier)],
);

/** Better Auth rate-limit storage (database mode, so limits hold across serverless instances). */
export const rateLimits = pgTable(
  'rate_limits',
  {
    id: idPk('rl'),
    key: text().notNull(),
    count: integer().notNull(),
    lastRequest: bigint({ mode: 'number' }).notNull(),
  },
  (t) => [uniqueIndex('rate_limits_key_uq').on(t.key)],
);
