import 'server-only';
import { eq } from 'drizzle-orm';
import { organizations, platformFeatures, users } from '@/db/schema';
import { invalidateAiTierCache } from '@/lib/ai/tiers';
import { ACTIVE_WORKSPACE_COOKIE } from '@/lib/context';
import { getDb } from '@/lib/db';
import { FEATURE_CATALOG } from '@/lib/features/catalog';
import { FEATURE_KEYS, type FeatureKey, type FeatureStatus } from '@/lib/features/keys';
import {
  createBatch,
  createInstitute,
  createUserRecord,
  enrollStudent,
  ensureTeacher,
  setTeacherFeatures,
  upsertRosterStudent,
} from '@/lib/tenancy';
import { resetTestRequest, setTestCookie, setTestSession } from './request';

/**
 * Factories for integration tests (on a `createTestDb()` database).
 *
 *   const t = await makeTeacher({ features: ['scheduling'] });
 *   await platformOn(['scheduling']);
 *   actAs(t.user, { workspace: t.orgId });
 *   const result = await createClass({ … });
 */
let counter = 0;
const unique = () => `${Date.now().toString(36)}${(counter++).toString(36)}`;

export async function makeUser(
  overrides: { name?: string; email?: string; platformRole?: 'admin' | null } = {},
) {
  const id = unique();
  return createUserRecord({
    name: overrides.name ?? `User ${id}`,
    email: overrides.email ?? `user-${id}@test.example`,
    platformRole: overrides.platformRole ?? null,
    emailVerified: true,
  });
}

/** Platform switches for the given keys (others untouched). Default status `on`. */
export async function platformOn(keys: readonly FeatureKey[] = FEATURE_KEYS, status: FeatureStatus = 'on') {
  const db = getDb();
  for (const key of keys) {
    await db
      .insert(platformFeatures)
      .values({ key, status, monthlyPricePaise: FEATURE_CATALOG[key].defaultPricePaise })
      .onConflictDoUpdate({ target: platformFeatures.key, set: { status } });
  }
  invalidateAiTierCache();
}

export async function setBeta(key: FeatureKey, allow: { userIds?: string[]; orgIds?: string[] }) {
  await getDb()
    .insert(platformFeatures)
    .values({ key, status: 'beta', betaUserIds: allow.userIds ?? [], betaOrgIds: allow.orgIds ?? [] })
    .onConflictDoUpdate({
      target: platformFeatures.key,
      set: { status: 'beta', betaUserIds: allow.userIds ?? [], betaOrgIds: allow.orgIds ?? [] },
    });
}

/** A teacher with a personal workspace and (optionally) a feature selection. */
export async function makeTeacher(options: { features?: readonly FeatureKey[]; name?: string } = {}) {
  const user = await makeUser({ name: options.name ?? 'Teacher' });
  const { orgId } = await ensureTeacher(user.id);
  if (options.features) await setTeacherFeatures(user.id, options.features);
  return { user, userId: user.id, orgId };
}

export async function makeInstitute(ownerId: string, name = `Institute ${unique()}`) {
  return createInstitute({ name, ownerId });
}

/** A student with an account enrolled in a new batch taught by `teacherId` in `orgId`. */
export async function makeStudent(input: {
  orgId: string;
  teacherId: string;
  batchId?: string;
  name?: string;
}) {
  const user = await makeUser({ name: input.name ?? 'Student' });
  const batchId =
    input.batchId ??
    (await createBatch({ orgId: input.orgId, name: `Batch ${unique()}`, teacherId: input.teacherId }))
      .batchId;
  const { studentId } = await upsertRosterStudent({
    orgId: input.orgId,
    name: user.name,
    email: user.email,
    userId: user.id,
  });
  await enrollStudent({ batchId, studentId });
  return { user, userId: user.id, studentId, batchId };
}

/** Signs in as `user` for subsequent context/action calls; optionally sets the active workspace cookie. */
export function actAs(
  user: { id: string; name: string; email: string } | null,
  options: { workspace?: string } = {},
) {
  resetTestRequest();
  if (!user) return;
  setTestSession({
    sessionId: `ses_test_${user.id}`,
    expiresAt: new Date(Date.now() + 3600_000),
    user: { id: user.id, name: user.name, email: user.email, emailVerified: true, image: null },
  });
  if (options.workspace) setTestCookie(ACTIVE_WORKSPACE_COOKIE, options.workspace);
}

export async function getOrg(orgId: string) {
  const [org] = await getDb().select().from(organizations).where(eq(organizations.id, orgId)).limit(1);
  return org;
}

export async function disableUser(userId: string) {
  await getDb().update(users).set({ disabledAt: new Date() }).where(eq(users.id, userId));
}
