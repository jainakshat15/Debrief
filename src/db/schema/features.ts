import { sql } from 'drizzle-orm';
import { boolean, check, index, integer, pgEnum, pgTable, primaryKey, text } from 'drizzle-orm/pg-core';
import { FEATURE_STATUSES } from '../../lib/features/keys';
import { users } from './auth';
import { organizations } from './orgs';
import { createdAt, updatedAt } from './_shared';

export const featureStatusEnum = pgEnum('feature_status', FEATURE_STATUSES);

/**
 * Switch 1 — platform (admin). One row per feature key. `beta` only allows teachers/workspaces in the allow-lists.
 * Price is per month in paise.
 */
export const platformFeatures = pgTable(
  'platform_features',
  {
    key: text().primaryKey(),
    status: featureStatusEnum().notNull().default('off'),
    monthlyPricePaise: integer().notNull().default(0),
    betaUserIds: text()
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    betaOrgIds: text()
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    /** Admin's internal note (rollout plan etc.). */
    note: text(),
    updatedById: text().references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [check('platform_features_price_nonneg', sql`${t.monthlyPricePaise} >= 0`)],
);

/**
 * Switch 2 — institute policy. Missing row = allowed. `allowed = false` blocks the feature for teachers inside that
 * institute. Personal workspaces have no policy.
 */
export const orgFeaturePolicies = pgTable(
  'org_feature_policies',
  {
    orgId: text()
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    featureKey: text().notNull(),
    allowed: boolean().notNull(),
    updatedById: text().references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [primaryKey({ columns: [t.orgId, t.featureKey] })],
);

/** Switch 3 — the teacher's selection (what they pay for). Applies in every workspace they teach in. */
export const teacherFeatures = pgTable(
  'teacher_features',
  {
    userId: text()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    featureKey: text().notNull(),
    selectedAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.featureKey] }),
    index('teacher_features_feature_idx').on(t.featureKey),
  ],
);

/** Admin overrides for AI tiers (defaults in src/lib/ai/tiers.ts). Admin may add tiers. */
export const aiTiers = pgTable('ai_tiers', {
  key: text().primaryKey(),
  label: text().notNull(),
  description: text(),
  /** Ordering and caps: higher rank = more capable/expensive. */
  rank: integer().notNull(),
  chatModel: text().notNull(),
  generateModel: text().notNull(),
  longContextModel: text().notNull(),
  active: boolean().notNull().default(true),
  updatedById: text().references(() => users.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** Singleton row (`id = 'default'`) with the platform base fee and tax. */
export const pricingSettings = pgTable(
  'pricing_settings',
  {
    id: text().primaryKey().default('default'),
    currency: text().notNull().default('INR'),
    baseFeePaise: integer().notNull().default(0),
    /** Tax in basis points (1800 = 18% GST). 0 = prices are tax-inclusive. */
    taxRateBps: integer().notNull().default(0),
    updatedById: text().references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    check('pricing_settings_base_nonneg', sql`${t.baseFeePaise} >= 0`),
    check('pricing_settings_tax_range', sql`${t.taxRateBps} BETWEEN 0 AND 10000`),
  ],
);
