import { z } from 'zod';
import { FEATURE_KEYS } from '@/lib/features/keys';
import { zEmail, zId, zOptionalText, zSlug, zText, zTimeZone } from '@/lib/validation';

/** Zod schemas shared by forms (client) and actions (server). Isomorphic. */

export const featureKeySchema = z.enum(FEATURE_KEYS);

export const TEACHER_ROLES = [
  'Teacher',
  'Head of department',
  'Founder / owner',
  'Tutor',
  'Mentor',
  'Career coach',
] as const;

export const EXAMS = [
  'CBSE',
  'ICSE',
  'State board',
  'IB',
  'IGCSE',
  'JEE',
  'NEET',
  'CUET',
  'SAT',
  'University',
  'Placement prep',
] as const;

export const INSTITUTION_KINDS = [
  'Coaching institute',
  'Test prep',
  'K-12 school',
  'College or university',
  'Online academy',
  'Independent tutor',
] as const;

export const profileSchema = z.object({
  name: zText(120, 'Your name'),
  title: zOptionalText(80),
  subjects: z.array(z.string().trim().min(1).max(80)).max(12, 'Up to 12 subjects'),
  exams: z.array(z.string().trim().min(1).max(40)).max(20),
  institutionKind: zOptionalText(60),
  timeZone: zTimeZone,
});
export type ProfileInput = z.input<typeof profileSchema>;

export const featureSelectionSchema = z.object({
  features: z.array(featureKeySchema).max(FEATURE_KEYS.length),
  /** Set when the teacher confirmed turning off features that have data. */
  confirmed: z.boolean().optional(),
});

export const aiTierSchema = z.object({ tier: z.string().trim().min(1).max(40) });

export const BATCH_COLOR_OPTIONS = ['accent', 'blue', 'violet', 'amber', 'red', 'green'] as const;

export const batchSchema = z.object({
  name: zText(80, 'Batch name'),
  kind: z.enum(['cohort', 'group']).default('cohort'),
  expectedSize: z.coerce.number().int().min(1).max(5000).nullable().optional(),
  description: zOptionalText(500),
  color: z.enum(BATCH_COLOR_OPTIONS).default('accent'),
});
export type BatchInput = z.input<typeof batchSchema>;

export const updateBatchSchema = batchSchema.extend({ batchId: zId('bat') });

export const INVITE_EXPIRY_DAYS = [1, 7, 14, 30, 90] as const;

export const emailListSchema = z
  .array(zEmail)
  .min(1, 'Add at least one email')
  .max(200, 'Up to 200 emails at a time');

export const emailInviteSchema = z.object({
  batchId: zId('bat'),
  emails: emailListSchema,
  message: zOptionalText(500),
});

export const onboardingBatchSchema = z.object({
  name: zText(80, 'Batch name'),
  emails: z.array(zEmail).max(200).default([]),
  csv: z.string().max(200_000).optional(),
});

export const createInstituteSchema = z.object({
  name: zText(120, 'Institute name'),
  slug: zSlug.optional(),
  kind: zOptionalText(60),
  alsoTeach: z.boolean().default(true),
});

export const instituteInviteSchema = z.object({
  orgId: zId('org'),
  emails: emailListSchema,
  role: z.enum(['teacher', 'admin']),
  message: zOptionalText(500),
});

export const instituteSettingsSchema = z.object({
  orgId: zId('org'),
  name: zText(120, 'Institute name'),
  timeZone: zTimeZone,
  kind: zOptionalText(60),
  aiMaxTier: z.string().trim().max(40).nullable(),
  botName: zOptionalText(60),
});

export const brandingSchema = z.object({
  orgId: zId('org'),
  brandColor: z
    .string()
    .trim()
    .regex(/^#[0-9a-fA-F]{6}$/, 'Use a colour like #0f766e')
    .nullable(),
  logoFileId: zId('fil').nullable().optional(),
});

export const policySchema = z.object({
  orgId: zId('org'),
  feature: featureKeySchema,
  allowed: z.boolean(),
});

export const joinCodeSchema = z.object({ code: z.string().trim().min(4, 'Enter a code or link').max(500) });

export const accountSchema = z.object({
  name: zText(120, 'Your name'),
  timeZone: zTimeZone,
});

// ---------------------------------------------------------------- AI context (Settings → AI context)

export const TEACHING_STYLES = [
  'Concept-first',
  'Problem-solving',
  'Exam-focused',
  'Discussion-led',
  'Visual and diagrams',
  'Socratic questioning',
  'Flipped classroom',
  'Project-based',
] as const;

export const AI_EMPHASIS = [
  'Misconceptions students voiced',
  'Exam tips and previous-year questions',
  'Formulas and definitions',
  'One practice problem per topic',
  'Real-world examples',
  'Doubts students raised',
  'Step-by-step derivations',
  'Vocabulary and key terms',
] as const;

export const AI_TONES = ['Encouraging', 'Neutral', 'Concise'] as const;
export const AI_LANGUAGES = ['English', 'British English', 'Hinglish', 'Hindi'] as const;

export const aiContextSchema = z.object({
  context: zOptionalText(2000),
  style: z.array(z.string().trim().min(1).max(60)).max(12).default([]),
  emphasis: z.array(z.string().trim().min(1).max(80)).max(12).default([]),
  tone: z.enum(AI_TONES).default('Encouraging'),
  language: z.string().trim().min(1, 'Pick a language').max(40),
  /** Notes for all teachers in the workspace (owners/admins only); leave out to keep them as they are. */
  orgNotes: z.string().trim().max(4000, 'Too long (max 4000)').optional(),
});
