import { z } from 'zod';
import { AI_TASK_KINDS_LIST } from './constants';
import { FEATURE_KEYS, FEATURE_STATUSES } from '@/lib/features/keys';
import { zDateKey, zEmail, zText } from '@/lib/validation';

/** Zod schemas shared by admin forms and actions (isomorphic). Money in the UI is rupees; actions store paise. */

const zFeatureKey = z.enum(FEATURE_KEYS);
const zUserId = z.string().regex(/^usr_[a-z0-9]+$/i, 'Unknown user');
const zOrgId = z.string().regex(/^org_[a-z0-9]+$/i, 'Unknown workspace');
const zRupees = z.coerce
  .number({ error: 'Enter an amount in rupees' })
  .min(0, 'Price can’t be negative')
  .max(1_000_000, 'That price looks too high')
  .refine((v) => Number.isInteger(Math.round(v * 1e6) / 1e4), 'Use at most two decimals (paise)');

// ---------------------------------------------------------------- features

export const setFeatureStatusSchema = z.object({
  key: zFeatureKey,
  status: z.enum(FEATURE_STATUSES),
});

export const setFeatureBetaSchema = z.object({
  key: zFeatureKey,
  userIds: z.array(zUserId).max(500),
  orgIds: z.array(zOrgId).max(500),
});

export const setFeaturePriceSchema = z.object({ key: zFeatureKey, priceRupees: zRupees });

export const setFeatureNoteSchema = z.object({
  key: zFeatureKey,
  note: z.string().trim().max(500, 'Keep the note under 500 characters'),
});

export const featureImpactSchema = z.object({
  key: zFeatureKey,
  status: z.enum(FEATURE_STATUSES),
  userIds: z.array(zUserId).max(500).optional(),
  orgIds: z.array(zOrgId).max(500).optional(),
});

// ---------------------------------------------------------------- pricing

export const pricingSettingsSchema = z.object({
  baseFeeRupees: zRupees,
  taxRatePct: z.coerce.number().min(0, 'Tax can’t be negative').max(100, 'Tax can’t be over 100%'),
});
export type PricingSettingsInput = z.input<typeof pricingSettingsSchema>;

export const bulkPricesSchema = z.object({
  prices: z
    .array(z.object({ key: zFeatureKey, priceRupees: zRupees }))
    .min(1)
    .max(FEATURE_KEYS.length),
});

// ---------------------------------------------------------------- AI

const zModelId = z
  .string()
  .trim()
  .min(3, 'Choose a model')
  .max(120)
  .regex(/^[a-z0-9._~-]+\/[a-z0-9._:~-]+$/i, 'Use an OpenRouter model id like "anthropic/claude-sonnet-5.5"');

export const updateTierSchema = z.object({
  key: z.string().regex(/^[a-z][a-z0-9_]{1,30}$/),
  label: zText(40, 'Name'),
  description: z.string().trim().max(200),
  models: z.object(
    Object.fromEntries(AI_TASK_KINDS_LIST.map((k) => [k, zModelId])) as Record<
      (typeof AI_TASK_KINDS_LIST)[number],
      typeof zModelId
    >,
  ),
});
export type UpdateTierInput = z.input<typeof updateTierSchema>;

export const setTierActiveSchema = z.object({
  key: z.string().regex(/^[a-z][a-z0-9_]{1,30}$/),
  active: z.boolean(),
});

export const aiBudgetSchema = z.object({
  /** Default monthly cap per teacher in USD (0 = no cap). */
  defaultUsd: z.coerce.number().min(0, 'Use 0 for no cap').max(100_000),
  warnPct: z.coerce.number().int().min(1, 'Between 1 and 100').max(100, 'Between 1 and 100'),
});

export const teacherBudgetSchema = z.object({
  userId: zUserId,
  /** null removes the override (the default applies); 0 = no cap for this teacher. */
  usd: z.coerce.number().min(0).max(100_000).nullable(),
});

export const testModelSchema = z.object({
  model: zModelId,
  prompt: z
    .string()
    .trim()
    .min(1, 'Write a short prompt')
    .max(2000, 'Keep the prompt under 2,000 characters'),
});

// ---------------------------------------------------------------- institutes and users

export const createInstituteSchema = z.object({
  name: zText(80, 'Institute name'),
  ownerEmail: zEmail,
});
export type CreateInstituteInput = z.input<typeof createInstituteSchema>;

export const setInstituteStatusSchema = z.object({
  orgId: zOrgId,
  status: z.enum(['active', 'suspended']),
});

export const setInstitutePolicySchema = z.object({
  orgId: zOrgId,
  key: zFeatureKey,
  allowed: z.boolean(),
});

export const setUserSuspendedSchema = z.object({ userId: zUserId, suspended: z.boolean() });
export const setUserAdminSchema = z.object({ userId: zUserId, admin: z.boolean() });
export const userIdSchema = z.object({ userId: zUserId });

// ---------------------------------------------------------------- jobs

export const jobIdSchema = z.object({ jobId: z.string().regex(/^job_[a-z0-9]+$/i, 'Unknown job') });

// ---------------------------------------------------------------- usage filters (search params)

export const RANGE_PRESETS = ['7d', '30d', '90d', 'month', 'custom'] as const;
export type RangePreset = (typeof RANGE_PRESETS)[number];

export const usageFilterSchema = z.object({
  range: z.enum(RANGE_PRESETS).catch('30d'),
  from: zDateKey.optional().catch(undefined),
  to: zDateKey.optional().catch(undefined),
  org: zOrgId.optional().catch(undefined),
  teacher: zUserId.optional().catch(undefined),
  q: z.string().trim().max(80).optional().catch(undefined),
  sort: z
    .enum(['name', 'students', 'activeStudents', 'classes', 'minutes', 'aiCost', 'price'])
    .catch('aiCost'),
  dir: z.enum(['asc', 'desc']).catch('desc'),
  page: z.coerce.number().int().min(1).max(10_000).catch(1),
});
export type UsageFilterInput = z.input<typeof usageFilterSchema>;
export type UsageFilter = z.output<typeof usageFilterSchema>;
