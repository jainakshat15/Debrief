import 'server-only';
import { and, eq } from 'drizzle-orm';
import { cache } from 'react';
import {
  aiConnections,
  memberships,
  organizations,
  orgFeaturePolicies,
  platformFeatures,
  teacherFeatures,
  users,
} from '@/db/schema';
import { getDb } from '@/lib/db';
import { AppError, featureDisabled } from '@/lib/errors';
import { CLOUD_AI_OFFERED } from '@/lib/ai/cloud';
import { AI_FEATURES, aiHelpersOn } from './catalog';
import { isFeatureKey, type FeatureKey } from './keys';
import {
  platformAllows,
  resolveFeatures,
  studentSide,
  validateSelection,
  type FeatureResolution,
  type PlatformFeatureState,
  type SelectionValidation,
} from './resolve';

/** Anything that carries an effective feature set (TeacherContext, StudentContext, JobContext…). */
export interface FeatureScope {
  features: ReadonlySet<FeatureKey>;
}

export function isEnabled(scope: FeatureScope, key: FeatureKey): boolean {
  return scope.features.has(key);
}

/** Throws FEATURE_DISABLED unless `key` is effective in `scope`. */
export function requireFeature(scope: FeatureScope, key: FeatureKey): void {
  if (!scope.features.has(key)) throw featureDisabled(key);
}

/** AI helpers inside free features need one of the paid AI features (they cost money on every use). */
export function requireAiHelpers(scope: FeatureScope): void {
  if (!aiHelpersOn(scope.features)) {
    throw new AppError('FEATURE_DISABLED', {
      message: 'AI isn’t set up yet. Choose one in Settings → AI.',
      retryable: false,
    });
  }
}

// ---------------------------------------------------------------- loaders (cached per request)

/** All platform switches. Missing rows count as `off`. */
export const loadPlatformFeatures = cache(
  async (): Promise<Partial<Record<FeatureKey, PlatformFeatureState>>> => {
    const rows = await getDb().select().from(platformFeatures);
    const out: Partial<Record<FeatureKey, PlatformFeatureState>> = {};
    for (const r of rows) {
      if (!isFeatureKey(r.key)) continue;
      out[r.key] = { status: r.status, betaUserIds: r.betaUserIds, betaOrgIds: r.betaOrgIds };
    }
    return out;
  },
);

const loadOrg = cache(async (orgId: string) => {
  const [org] = await getDb()
    .select({ id: organizations.id, type: organizations.type })
    .from(organizations)
    .where(eq(organizations.id, orgId))
    .limit(1);
  return org ?? null;
});

const loadInstitutePolicy = cache(async (orgId: string): Promise<Partial<Record<FeatureKey, boolean>>> => {
  const rows = await getDb().select().from(orgFeaturePolicies).where(eq(orgFeaturePolicies.orgId, orgId));
  const out: Partial<Record<FeatureKey, boolean>> = {};
  for (const r of rows) if (isFeatureKey(r.featureKey)) out[r.featureKey] = r.allowed;
  return out;
});

export const loadTeacherSelection = cache(async (userId: string): Promise<FeatureKey[]> => {
  const rows = await getDb()
    .select({ featureKey: teacherFeatures.featureKey })
    .from(teacherFeatures)
    .where(eq(teacherFeatures.userId, userId));
  return rows.map((r) => r.featureKey).filter(isFeatureKey);
});

/** The teacher uses their own AI (a key of theirs or a model on their computer). */
const hasOwnAi = cache(async (userId: string): Promise<boolean> => {
  const [row] = await getDb()
    .select({ provider: aiConnections.provider })
    .from(aiConnections)
    .where(
      and(
        eq(aiConnections.userId, userId),
        eq(aiConnections.active, true),
        CLOUD_AI_OFFERED ? undefined : eq(aiConnections.provider, 'local'),
      ),
    )
    .limit(1);
  return !!row;
});

const resolveCached = cache(async (userId: string, orgId: string | null): Promise<FeatureResolution> => {
  const [platform, org, policy, selection, ownAi] = await Promise.all([
    loadPlatformFeatures(),
    orgId ? loadOrg(orgId) : Promise.resolve(null),
    orgId ? loadInstitutePolicy(orgId) : Promise.resolve({}),
    loadTeacherSelection(userId),
    hasOwnAi(userId),
  ]);
  return resolveFeatures({ userId, org, platform, institutePolicy: policy, selection, ownAi });
});

/**
 * The full resolution for a teacher in a workspace: effective set, what they may pick (`available`),
 * and per-feature state with the blocking reason. Cached per request.
 */
export function resolveEffectiveFeatures({
  userId,
  orgId,
}: {
  userId: string;
  orgId: string | null;
}): Promise<FeatureResolution> {
  return resolveCached(userId, orgId);
}

const accessCached = cache(async (teacherId: string, orgId: string): Promise<boolean> => {
  const [row] = await getDb()
    .select({ disabledAt: users.disabledAt, orgStatus: organizations.status })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .innerJoin(organizations, eq(organizations.id, memberships.orgId))
    .where(
      and(
        eq(memberships.userId, teacherId),
        eq(memberships.orgId, orgId),
        eq(memberships.role, 'teacher'),
        eq(memberships.status, 'active'),
      ),
    )
    .limit(1);
  return !!row && !row.disabledAt && row.orgStatus !== 'suspended';
});

/**
 * True while `teacherId` may still work in `orgId`: an active `teacher` membership, the account isn't disabled and
 * the workspace isn't suspended. Background work (jobs, webhooks, notifications) for anyone else stops.
 */
export function teacherHasAccess({ teacherId, orgId }: { teacherId: string; orgId: string }): Promise<boolean> {
  return accessCached(teacherId, orgId);
}

/**
 * True when `key` is effective for `teacherId` in `orgId` (jobs, webhooks, notifications, widgets) **and** the teacher
 * still has access there (`teacherHasAccess`): a teacher who left, was disabled or whose institute is suspended has no
 * features for background work.
 */
export async function isFeatureEnabledFor(
  { teacherId, orgId }: { teacherId: string; orgId: string | null },
  key: FeatureKey,
): Promise<boolean> {
  if (orgId && !(await teacherHasAccess({ teacherId, orgId }))) return false;
  const r = await resolveCached(teacherId, orgId);
  return r.effective.has(key);
}

/**
 * The student side of a teacher in a workspace — the one check for "this teacher's student side is visible to this
 * student". `features` is what students may see in the portal (empty when the teacher has `student_portal` off, so
 * every student-side read that checks it also enforces the per-teacher portal); `deliverable` is for email-only
 * delivery; `portal: false` = email-only.
 */
export async function studentFeaturesFor({
  teacherId,
  orgId,
}: {
  teacherId: string;
  orgId: string;
}): Promise<{ features: Set<FeatureKey>; deliverable: Set<FeatureKey>; portal: boolean }> {
  const r = await resolveCached(teacherId, orgId);
  return studentSide(r.effective);
}

/** Platform switch only (status + beta allow-list) — for surfaces without a teacher, e.g. public pages. */
export async function isPlatformEnabled(
  key: FeatureKey,
  { userId, orgId }: { userId?: string | null; orgId?: string | null } = {},
): Promise<boolean> {
  const platform = await loadPlatformFeatures();
  return platformAllows(platform[key], userId ?? '', orgId ?? null).allowed;
}

/** The platform runs AI for this teacher itself, whatever they connected. */
export async function isAiOfferedByPlatform(userId: string, orgId: string | null): Promise<boolean> {
  const platform = await loadPlatformFeatures();
  return AI_FEATURES.some((k) => platformAllows(platform[k], userId, orgId).allowed);
}

/** Validates a teacher's requested selection for a workspace (adds dependencies, rejects unavailable keys). */
export async function validateTeacherSelection(
  { userId, orgId }: { userId: string; orgId: string | null },
  requested: Iterable<FeatureKey>,
): Promise<SelectionValidation> {
  const r = await resolveCached(userId, orgId);
  return validateSelection(requested, r.available);
}
