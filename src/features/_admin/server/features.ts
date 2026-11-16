import 'server-only';
import { and, countDistinct, eq, gte, inArray, isNull, notInArray, sql, type SQL } from 'drizzle-orm';
import {
  batchTeachers,
  enrollments,
  memberships,
  organizations,
  platformFeatures,
  teacherFeatures,
  usageEvents,
  users,
} from '@/db/schema';
import { audit, diffOf } from '@/lib/audit';
import { getDb, withTransaction, type Db } from '@/lib/db';
import { addDays } from '@/lib/dates';
import type { AdminContext } from '@/lib/context';
import { notFound, validation } from '@/lib/errors';
import { dependantsOf, FEATURE_CATALOG } from '@/lib/features/catalog';
import { FEATURE_KEYS, isFeatureKey, type FeatureKey, type FeatureStatus } from '@/lib/features/keys';
import { rupeesToPaise } from '@/lib/money';
import { affectsRecording, sweepAfterAccessChange } from '@/features/_platform';
import { activeTeacherIds } from './people';
import { num, queryRows } from './sql';

/** Platform switch, rollout, price, adoption and usage for every feature. */

export interface AdminFeatureRow {
  key: FeatureKey;
  name: string;
  description: string;
  category: string;
  dependsOn: readonly FeatureKey[];
  dependants: FeatureKey[];
  studentFacing: boolean;
  studentBenefit: string | null;
  status: FeatureStatus;
  pricePaise: number;
  defaultPricePaise: number;
  betaUserIds: string[];
  betaOrgIds: string[];
  note: string | null;
  updatedAt: Date | null;
  /** Active teachers who selected the feature. */
  adopters: number;
  /** Active teachers in total (denominator for adoption). */
  eligibleTeachers: number;
  /** usage_events with this feature in the last 30 days. */
  events30d: number;
}

export async function listAdminFeatures(db: Db = getDb()): Promise<AdminFeatureRow[]> {
  const since = addDays(new Date(), -30);
  const teachers = activeTeacherIds(db);
  const [rows, adoption, eligible, usage] = await Promise.all([
    db.select().from(platformFeatures),
    db
      .select({ key: teacherFeatures.featureKey, n: countDistinct(teacherFeatures.userId) })
      .from(teacherFeatures)
      .where(inArray(teacherFeatures.userId, teachers))
      .groupBy(teacherFeatures.featureKey),
    db.select({ n: sql<number>`count(*)::int` }).from(teachers.as('t')),
    db
      .select({ key: usageEvents.feature, n: sql<number>`count(*)::int` })
      .from(usageEvents)
      .where(gte(usageEvents.createdAt, since))
      .groupBy(usageEvents.feature),
  ]);
  const byKey = new Map(rows.map((r) => [r.key, r]));
  const adopt = new Map(adoption.map((r) => [r.key, Number(r.n)]));
  const used = new Map(usage.map((r) => [r.key, r.n]));
  const eligibleTeachers = eligible[0]?.n ?? 0;
  return FEATURE_KEYS.map((key) => {
    const def = FEATURE_CATALOG[key];
    const row = byKey.get(key);
    return {
      key,
      name: def.name,
      description: def.description,
      category: def.category,
      dependsOn: def.dependsOn,
      dependants: dependantsOf(key),
      studentFacing: def.studentFacing,
      studentBenefit: def.studentBenefit,
      status: row?.status ?? 'off',
      pricePaise: row?.monthlyPricePaise ?? def.defaultPricePaise,
      defaultPricePaise: def.defaultPricePaise,
      betaUserIds: row?.betaUserIds ?? [],
      betaOrgIds: row?.betaOrgIds ?? [],
      note: row?.note ?? null,
      updatedAt: row?.updatedAt ?? null,
      adopters: adopt.get(key) ?? 0,
      eligibleTeachers,
      events30d: used.get(key) ?? 0,
    };
  });
}

// ---------------------------------------------------------------- impact preview

export interface FeatureImpact {
  key: FeatureKey;
  from: FeatureStatus;
  to: FeatureStatus;
  /** The feature plus every feature that depends on it (they go dark with it). */
  affectedKeys: FeatureKey[];
  /** Teachers who selected one of `affectedKeys` and would lose access (in at least one workspace). */
  teachersLosing: number;
  /** Teachers who selected it and would gain access (turning on / widening beta). */
  teachersGaining: number;
  /** Distinct roster students in batches of the teachers losing access. */
  studentsLosing: number;
  /** What students lose, from the catalog (student-facing affected features). */
  studentLosses: { key: FeatureKey; name: string; benefit: string }[];
  /** Dependencies that are off — the feature stays unavailable until they are on. */
  blockedBy: FeatureKey[];
}

function allowed(status: FeatureStatus, userIds: readonly string[], orgIds: readonly string[]) {
  return { status, userIds, orgIds };
}

/** Teachers (selected any of `keys`) who are NOT allowed under the given rollout, as a subquery. */
function losingTeachers(db: Db, keys: FeatureKey[], rollout: ReturnType<typeof allowed>): SQL | null {
  if (rollout.status === 'on') return null;
  const conds: SQL[] = [inArray(teacherFeatures.featureKey, keys), isNull(users.disabledAt)];
  if (rollout.status === 'beta') {
    if (rollout.userIds.length) conds.push(notInArray(teacherFeatures.userId, [...rollout.userIds]));
    // Loses access in at least one workspace they teach in that isn't allow-listed.
    const orgCond = rollout.orgIds.length ? notInArray(memberships.orgId, [...rollout.orgIds]) : sql`true`;
    conds.push(
      sql`exists (select 1 from ${memberships} where ${memberships.userId} = ${teacherFeatures.userId} and ${memberships.role} = 'teacher' and ${memberships.status} = 'active' and ${orgCond})`,
    );
  }
  return sql`(${db
    .selectDistinct({ id: sql<string>`${teacherFeatures.userId}`.as('id') })
    .from(teacherFeatures)
    .innerJoin(users, eq(users.id, teacherFeatures.userId))
    .where(and(...conds))})`;
}

async function countSql(db: Db, sub: SQL | null): Promise<number> {
  if (!sub) return 0;
  const [r] = await queryRows<{ n: unknown }>(db, sql`select count(*)::int as n from ${sub} as t`);
  return num(r?.n);
}

/** Rows of `a` that are not in `b` (null = nobody blocked). */
async function exceptCount(db: Db, a: SQL | null, b: SQL | null): Promise<number> {
  if (!a) return 0;
  if (!b) return countSql(db, a);
  const [r] = await queryRows<{ n: unknown }>(
    db,
    sql`select count(*)::int as n from (${a} except ${b}) as t`,
  );
  return num(r?.n);
}

export async function previewFeatureChange(
  input: { key: FeatureKey; status: FeatureStatus; userIds?: string[]; orgIds?: string[] },
  db: Db = getDb(),
): Promise<FeatureImpact> {
  const [row] = await db.select().from(platformFeatures).where(eq(platformFeatures.key, input.key)).limit(1);
  const current = allowed(row?.status ?? 'off', row?.betaUserIds ?? [], row?.betaOrgIds ?? []);
  const next = allowed(
    input.status,
    input.userIds ?? row?.betaUserIds ?? [],
    input.orgIds ?? row?.betaOrgIds ?? [],
  );
  const affectedKeys = [input.key, ...dependantsOf(input.key)];

  // A teacher is "blocked" under a rollout when they selected an affected feature but the rollout excludes them.
  const blockedNext = losingTeachers(db, affectedKeys, next);
  const blockedNow = losingTeachers(db, affectedKeys, current);
  const [teachersLosing, teachersGaining] = await Promise.all([
    exceptCount(db, blockedNext, blockedNow),
    exceptCount(db, blockedNow, blockedNext),
  ]);

  let studentsLosing = 0;
  if (blockedNext && teachersLosing > 0) {
    const losingSet = blockedNow ? sql`(${blockedNext} except ${blockedNow})` : blockedNext;
    const orgCond =
      next.status === 'beta' && next.orgIds.length
        ? notInArray(batchTeachers.orgId, [...next.orgIds])
        : sql`true`;
    const [r] = await db
      .select({ n: countDistinct(enrollments.studentId) })
      .from(enrollments)
      .innerJoin(batchTeachers, eq(batchTeachers.batchId, enrollments.batchId))
      .where(
        and(
          eq(enrollments.status, 'active'),
          sql`${batchTeachers.userId} in (select id from ${losingSet} as lt)`,
          orgCond,
        ),
      );
    studentsLosing = Number(r?.n ?? 0);
  }

  const statuses = await db
    .select({ key: platformFeatures.key, status: platformFeatures.status })
    .from(platformFeatures);
  const statusOf = new Map(statuses.map((s) => [s.key, s.status]));
  const blockedBy = FEATURE_CATALOG[input.key].dependsOn.filter((d) => (statusOf.get(d) ?? 'off') === 'off');

  return {
    key: input.key,
    from: current.status,
    to: next.status,
    affectedKeys,
    teachersLosing,
    teachersGaining,
    studentsLosing,
    studentLosses: affectedKeys.flatMap((k) => {
      const def = FEATURE_CATALOG[k];
      return def.studentFacing && def.studentBenefit
        ? [{ key: k, name: def.name, benefit: def.studentBenefit }]
        : [];
    }),
    blockedBy: next.status === 'off' ? [] : [...blockedBy],
  };
}

// ---------------------------------------------------------------- mutations (audited)

async function loadRow(db: Db, key: FeatureKey) {
  const [row] = await db.select().from(platformFeatures).where(eq(platformFeatures.key, key)).limit(1);
  return row;
}

async function upsertFeature(
  db: Db,
  key: FeatureKey,
  set: Partial<typeof platformFeatures.$inferInsert>,
  actorId: string,
) {
  await db
    .insert(platformFeatures)
    .values({
      key,
      monthlyPricePaise: FEATURE_CATALOG[key].defaultPricePaise,
      ...set,
      updatedById: actorId,
    })
    .onConflictDoUpdate({
      target: platformFeatures.key,
      set: { ...set, updatedById: actorId, updatedAt: new Date() },
    });
}

export async function setFeatureStatus(
  ctx: AdminContext,
  input: { key: FeatureKey; status: FeatureStatus },
): Promise<{ status: FeatureStatus }> {
  const result = await withTransaction(async (tx) => {
    const before = await loadRow(tx, input.key);
    if ((before?.status ?? 'off') === input.status) return { status: input.status };
    await upsertFeature(tx, input.key, { status: input.status }, ctx.userId);
    await audit(
      { userId: ctx.userId },
      'feature.status_changed',
      { type: 'feature', id: input.key },
      { status: { from: before?.status ?? 'off', to: input.status } },
      { db: tx },
    );
    return { status: input.status };
  });
  // Turning recording (or what it depends on) off or into beta: scheduled bots that are no longer wanted leave.
  if (input.status !== 'on' && affectsRecording(input.key)) await sweepAfterAccessChange({});
  return result;
}

export async function setFeatureBeta(
  ctx: AdminContext,
  input: { key: FeatureKey; userIds: string[]; orgIds: string[] },
): Promise<{ userIds: string[]; orgIds: string[] }> {
  const result = await setBetaRow(ctx, input);
  if (affectsRecording(input.key)) await sweepAfterAccessChange({});
  return result;
}

async function setBetaRow(
  ctx: AdminContext,
  input: { key: FeatureKey; userIds: string[]; orgIds: string[] },
): Promise<{ userIds: string[]; orgIds: string[] }> {
  const userIds = [...new Set(input.userIds)];
  const orgIds = [...new Set(input.orgIds)];
  const db = getDb();
  if (userIds.length) {
    const found = await db.select({ id: users.id }).from(users).where(inArray(users.id, userIds));
    if (found.length !== userIds.length) throw validation({ userIds: ['Some teachers no longer exist'] });
  }
  if (orgIds.length) {
    const found = await db
      .select({ id: organizations.id })
      .from(organizations)
      .where(inArray(organizations.id, orgIds));
    if (found.length !== orgIds.length) throw validation({ orgIds: ['Some workspaces no longer exist'] });
  }
  return withTransaction(async (tx) => {
    const before = await loadRow(tx, input.key);
    await upsertFeature(tx, input.key, { betaUserIds: userIds, betaOrgIds: orgIds }, ctx.userId);
    await audit(
      { userId: ctx.userId },
      'feature.beta_updated',
      { type: 'feature', id: input.key },
      diffOf(
        { betaUserIds: before?.betaUserIds ?? [], betaOrgIds: before?.betaOrgIds ?? [] },
        { betaUserIds: userIds, betaOrgIds: orgIds },
      ),
      { db: tx },
    );
    return { userIds, orgIds };
  });
}

export async function setFeaturePrices(
  ctx: AdminContext,
  prices: { key: FeatureKey; priceRupees: number }[],
): Promise<{ changed: number }> {
  return withTransaction(async (tx) => {
    let changed = 0;
    for (const p of prices) {
      const paise = rupeesToPaise(p.priceRupees);
      const before = await loadRow(tx, p.key);
      const from = before?.monthlyPricePaise ?? FEATURE_CATALOG[p.key].defaultPricePaise;
      if (before && from === paise) continue;
      await upsertFeature(tx, p.key, { monthlyPricePaise: paise }, ctx.userId);
      await audit(
        { userId: ctx.userId },
        'feature.price_changed',
        { type: 'feature', id: p.key },
        { monthlyPricePaise: { from, to: paise } },
        { db: tx },
      );
      changed++;
    }
    return { changed };
  });
}

export async function setFeatureNote(
  ctx: AdminContext,
  input: { key: FeatureKey; note: string },
): Promise<void> {
  await withTransaction(async (tx) => {
    const before = await loadRow(tx, input.key);
    const note = input.note || null;
    await upsertFeature(tx, input.key, { note }, ctx.userId);
    await audit(
      { userId: ctx.userId },
      'feature.note_updated',
      { type: 'feature', id: input.key },
      diffOf({ note: before?.note ?? null }, { note }),
      { db: tx },
    );
  });
}

/** Teachers and workspaces for the beta allow-list pickers (names only). */
export async function betaCandidates(
  db: Db = getDb(),
): Promise<{
  teachers: { id: string; name: string; email: string }[];
  orgs: { id: string; name: string; type: string }[];
}> {
  const teachers = await db
    .selectDistinct({ id: users.id, name: users.name, email: users.email })
    .from(users)
    .innerJoin(memberships, and(eq(memberships.userId, users.id), eq(memberships.role, 'teacher')))
    .where(isNull(users.disabledAt))
    .orderBy(users.name)
    .limit(2000);
  const orgs = await db
    .select({ id: organizations.id, name: organizations.name, type: organizations.type })
    .from(organizations)
    .orderBy(organizations.type, organizations.name)
    .limit(2000);
  return { teachers, orgs };
}

export function assertFeatureKey(key: string): FeatureKey {
  if (!isFeatureKey(key)) throw notFound('Feature');
  return key;
}
