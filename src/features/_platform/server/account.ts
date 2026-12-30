import 'server-only';
import { eq } from 'drizzle-orm';
import { teacherProfiles, users } from '@/db/schema';
import { loadAiTiers, type AiTier } from '@/lib/ai/tiers';
import { audit } from '@/lib/audit';
import { loadPricingSettings, priceFor, type PriceBreakdown } from '@/lib/billing';
import { getDb, withTransaction } from '@/lib/db';
import { validation } from '@/lib/errors';
import { loadTeacherSelection, resolveEffectiveFeatures, validateTeacherSelection } from '@/lib/features';
import type { FeatureKey } from '@/lib/features/keys';
import type { FeatureResolution } from '@/lib/features/resolve';
import { FEATURE_CATALOG, needsOwnAi } from '@/lib/features/catalog';
import { track } from '@/lib/usage';
import { ensureTeacher, setTeacherFeatures } from '@/lib/tenancy';
import { sweepAfterAccessChange } from './access-cleanup';
import type { z } from 'zod';
import type { profileSchema } from '../schemas';

/** Onboarding steps, in order. The draft remembers the furthest step so the stepper resumes there. */
export const ONBOARDING_STEPS = ['profile', 'features', 'ai', 'batch', 'syllabus'] as const;
export type OnboardingStepId = (typeof ONBOARDING_STEPS)[number];

export interface OnboardingDraft {
  /** Index of the furthest step reached. */
  step: number;
  subjects?: string[];
  batchCreated?: string | null;
}

function readDraft(raw: Record<string, unknown> | null | undefined): OnboardingDraft {
  const step =
    typeof raw?.step === 'number' && raw.step >= 0 ? Math.min(raw.step, ONBOARDING_STEPS.length - 1) : 0;
  const subjects = Array.isArray(raw?.subjects)
    ? raw.subjects.filter((s): s is string => typeof s === 'string')
    : [];
  const batchCreated = typeof raw?.batchCreated === 'string' ? raw.batchCreated : null;
  return { step, subjects, batchCreated };
}

export interface TeacherAccount {
  userId: string;
  name: string;
  email: string;
  timeZone: string;
  isTeacher: boolean;
  title: string | null;
  subjects: string[];
  exams: string[];
  institutionKind: string | null;
  aiTier: string;
  onboarded: boolean;
  draft: OnboardingDraft;
}

/** Profile + onboarding state of a (possibly new) teacher. */
export async function loadTeacherAccount(userId: string): Promise<TeacherAccount> {
  const db = getDb();
  const [row] = await db
    .select({
      name: users.name,
      email: users.email,
      timeZone: users.timeZone,
      userOnboardedAt: users.onboardedAt,
      profileUserId: teacherProfiles.userId,
      title: teacherProfiles.title,
      subjectLabel: teacherProfiles.subjectLabel,
      exams: teacherProfiles.exams,
      institutionKind: teacherProfiles.institutionKind,
      aiTier: teacherProfiles.aiTier,
      onboardedAt: teacherProfiles.onboardedAt,
      draft: teacherProfiles.onboardingDraft,
    })
    .from(users)
    .leftJoin(teacherProfiles, eq(teacherProfiles.userId, users.id))
    .where(eq(users.id, userId))
    .limit(1);
  if (!row) throw validation({}, 'Account not found');
  const draft = readDraft(row.draft);
  const subjects =
    draft.subjects && draft.subjects.length
      ? draft.subjects
      : (row.subjectLabel ?? '')
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
  return {
    userId,
    name: row.name,
    email: row.email,
    timeZone: row.timeZone,
    isTeacher: row.profileUserId !== null,
    title: row.title ?? null,
    subjects,
    exams: row.exams ?? [],
    institutionKind: row.institutionKind ?? null,
    aiTier: row.aiTier ?? 'standard',
    onboarded: Boolean(row.onboardedAt ?? row.userOnboardedAt),
    draft,
  };
}

async function bumpStep(userId: string, step: number, patch: Partial<OnboardingDraft> = {}) {
  const db = getDb();
  const [row] = await db
    .select({ draft: teacherProfiles.onboardingDraft })
    .from(teacherProfiles)
    .where(eq(teacherProfiles.userId, userId))
    .limit(1);
  const current = readDraft(row?.draft);
  const next: OnboardingDraft = { ...current, ...patch, step: Math.max(current.step, step) };
  await db
    .update(teacherProfiles)
    .set({ onboardingDraft: { ...next } })
    .where(eq(teacherProfiles.userId, userId));
}

/**
 * Step 1 (and Settings → Profile): makes the person a teacher (personal workspace, idempotent) and saves the
 * profile. Returns the personal workspace id.
 */
export async function saveTeacherProfile(
  userId: string,
  input: z.output<typeof profileSchema>,
  options: { onboardingStep?: number } = {},
): Promise<{ orgId: string }> {
  const { orgId } = await ensureTeacher(userId);
  await withTransaction(async (tx) => {
    await tx.update(users).set({ name: input.name, timeZone: input.timeZone }).where(eq(users.id, userId));
    await tx
      .update(teacherProfiles)
      .set({
        title: input.title ?? null,
        subjectLabel: input.subjects.join(', ') || null,
        exams: input.exams,
        institutionKind: input.institutionKind ?? null,
      })
      .where(eq(teacherProfiles.userId, userId));
  });
  if (options.onboardingStep !== undefined)
    await bumpStep(userId, options.onboardingStep, { subjects: input.subjects });
  return { orgId };
}

export interface FeatureSaveResult {
  selection: FeatureKey[];
  added: FeatureKey[];
  removed: FeatureKey[];
  price: PriceBreakdown;
}

/**
 * Saves the teacher's feature selection after checking it against what the platform (and the institute of the
 * workspace they're in) allows. Dependencies are added automatically. Data of switched-off features is kept.
 */
export async function saveFeatureSelection(
  scope: { userId: string; orgId: string | null; requestId?: string },
  requested: readonly FeatureKey[],
): Promise<FeatureSaveResult> {
  const before = await loadTeacherSelection(scope.userId);
  const resolution = await resolveEffectiveFeatures(scope);
  // AI features chosen earlier wait for the teacher to connect an AI again; the picker can't tick or untick them.
  const waitsForAi = (k: FeatureKey) => needsOwnAi(k, resolution.states[k].reason);
  const result = await validateTeacherSelection(
    scope,
    requested.filter((k) => !(waitsForAi(k) && before.includes(k))),
  );
  if (!result.ok) {
    const names = result.rejected.map((k) => FEATURE_CATALOG[k].name).join(', ');
    throw validation({ features: [`Not available to you: ${names}`] }, `Not available to you: ${names}`);
  }
  // Keep features the teacher had selected that are blocked only in this workspace (they pay per teacher, not
  // per workspace): an institute policy must not silently drop their personal selection.
  const keptBlocked = before.filter(
    (k) =>
      !resolution.available.has(k) && (resolution.states[k].reason === 'institute_blocked' || waitsForAi(k)),
  );
  const selection = [...new Set([...result.selection, ...keptBlocked])];
  await setTeacherFeatures(scope.userId, selection);
  const removed = before.filter((k) => !selection.includes(k));
  const added = selection.filter((k) => !before.includes(k));
  if (removed.includes('recording')) await sweepAfterAccessChange({ teacherId: scope.userId });
  await audit(
    { userId: scope.userId, orgId: scope.orgId, requestId: scope.requestId },
    'teacher.features_changed',
    { type: 'user', id: scope.userId },
    { added, removed },
  );
  await track(
    { kind: 'explicit', userId: scope.userId, role: 'teacher', orgId: scope.orgId, teacherId: scope.userId },
    '_platform.features_saved',
    { count: selection.length, added: added.length, removed: removed.length },
  );
  return { selection, added: result.added, removed, price: priceFor(selection, await loadPricingSettings()) };
}

export async function availableAiTiers(): Promise<AiTier[]> {
  return loadAiTiers();
}

export async function saveAiTier(userId: string, tier: string): Promise<AiTier> {
  const tiers = await loadAiTiers();
  const found = tiers.find((t) => t.key === tier);
  if (!found) throw validation({ tier: ['Pick one of the listed tiers'] });
  await ensureTeacher(userId);
  await getDb().update(teacherProfiles).set({ aiTier: found.key }).where(eq(teacherProfiles.userId, userId));
  await audit({ userId }, 'teacher.ai_tier_changed', { type: 'user', id: userId }, { tier: found.key });
  return found;
}

export async function advanceOnboarding(userId: string, step: number, patch: Partial<OnboardingDraft> = {}) {
  await bumpStep(userId, step, patch);
}

export async function completeOnboarding(userId: string): Promise<void> {
  const now = new Date();
  await withTransaction(async (tx) => {
    await tx
      .update(teacherProfiles)
      .set({ onboardedAt: now, onboardingDraft: null })
      .where(eq(teacherProfiles.userId, userId));
    await tx.update(users).set({ onboardedAt: now }).where(eq(users.id, userId));
  });
  await track(
    { kind: 'explicit', userId, role: 'teacher', orgId: null, teacherId: userId },
    '_platform.onboarding_completed',
  );
}

/** Everything the feature picker needs (server → client props). */
export interface FeaturePickerData {
  resolution: {
    available: FeatureKey[];
    effective: FeatureKey[];
    states: Record<
      FeatureKey,
      { available: boolean; reason: string | null; missingDependencies: FeatureKey[] }
    >;
  };
  selection: FeatureKey[];
  prices: Partial<Record<FeatureKey, number>>;
  baseFeePaise: number;
  taxRateBps: number;
}

export async function loadFeaturePicker(userId: string, orgId: string | null): Promise<FeaturePickerData> {
  const [resolution, selection, pricing] = await Promise.all([
    resolveEffectiveFeatures({ userId, orgId }),
    loadTeacherSelection(userId),
    loadPricingSettings(),
  ]);
  return {
    resolution: serialiseResolution(resolution),
    selection,
    prices: pricing.prices,
    baseFeePaise: pricing.baseFeePaise,
    taxRateBps: pricing.taxRateBps,
  };
}

function serialiseResolution(r: FeatureResolution): FeaturePickerData['resolution'] {
  const states = {} as FeaturePickerData['resolution']['states'];
  for (const [key, s] of Object.entries(r.states) as [
    FeatureKey,
    FeatureResolution['states'][FeatureKey],
  ][]) {
    states[key] = { available: s.available, reason: s.reason, missingDependencies: s.missingDependencies };
  }
  return { available: [...r.available], effective: [...r.effective], states };
}
