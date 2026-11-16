import 'server-only';
import { and, eq, sql } from 'drizzle-orm';
import { batches, memberships, orgFeaturePolicies, organizations, users } from '@/db/schema';
import { audit } from '@/lib/audit';
import type { AdminContext } from '@/lib/context';
import { getDb, withTransaction, type Db } from '@/lib/db';
import { notFound, validation } from '@/lib/errors';
import { FEATURE_KEYS, isFeatureKey, type FeatureKey } from '@/lib/features/keys';
import { createInstitute as createInstituteRecord, getUsersByEmail } from '@/lib/tenancy';
import { affectsRecording, sweepAfterAccessChange } from '@/features/_platform';
import { num, queryRows } from './sql';
import { toDateOrNull } from './usage';

export interface InstituteRow {
  orgId: string;
  name: string;
  slug: string;
  status: string;
  ownerId: string;
  ownerName: string;
  ownerEmail: string;
  teachers: number;
  admins: number;
  students: number;
  batches: number;
  blockedFeatures: number;
  createdAt: Date | null;
}

export async function listInstitutes(
  opts: { q?: string; limit: number; offset: number },
  db: Db = getDb(),
): Promise<{ rows: InstituteRow[]; total: number }> {
  const search = opts.q
    ? sql`and (o.name ilike ${`%${opts.q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`} or o.slug ilike ${`%${opts.q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`})`
    : sql``;
  const rows = await queryRows<Record<string, unknown>>(
    db,
    sql`
    select o.id, o.name, o.slug, o.status, o.owner_id, o.created_at, u.name as owner_name, u.email as owner_email,
           (select count(distinct m.user_id) from ${memberships} m where m.org_id = o.id and m.role = 'teacher')::int as teachers,
           (select count(distinct m.user_id) from ${memberships} m where m.org_id = o.id and m.role in ('owner', 'admin'))::int as admins,
           (select count(distinct m.user_id) from ${memberships} m where m.org_id = o.id and m.role = 'student')::int as students,
           (select count(*) from ${batches} b where b.org_id = o.id and b.archived_at is null)::int as batches,
           (select count(*) from ${orgFeaturePolicies} p where p.org_id = o.id and p.allowed = false)::int as blocked,
           count(*) over ()::int as total
      from ${organizations} o join ${users} u on u.id = o.owner_id
     where o.type = 'institute' ${search}
     order by o.name asc
     limit ${opts.limit} offset ${opts.offset}`,
  );
  return {
    total: num(rows[0]?.total),
    rows: rows.map((r) => ({
      orgId: String(r.id),
      name: String(r.name),
      slug: String(r.slug),
      status: String(r.status),
      ownerId: String(r.owner_id),
      ownerName: String(r.owner_name),
      ownerEmail: String(r.owner_email),
      teachers: num(r.teachers),
      admins: num(r.admins),
      students: num(r.students),
      batches: num(r.batches),
      blockedFeatures: num(r.blocked),
      createdAt: toDateOrNull(r.created_at),
    })),
  };
}

export async function createInstitute(
  ctx: AdminContext,
  input: { name: string; ownerEmail: string },
): Promise<{ orgId: string; slug: string }> {
  const [owner] = await getUsersByEmail([input.ownerEmail]);
  if (!owner) {
    throw validation({ ownerEmail: ['No account uses this email yet. Ask them to sign up first.'] });
  }
  return withTransaction(async (tx) => {
    const created = await createInstituteRecord({ name: input.name, ownerId: owner.id }, tx);
    await audit(
      { userId: ctx.userId, orgId: created.orgId },
      'org.created',
      { type: 'organization', id: created.orgId },
      { name: input.name, ownerId: owner.id },
      { db: tx },
    );
    return created;
  });
}

export interface InstituteDetail {
  orgId: string;
  name: string;
  slug: string;
  status: string;
  type: string;
  timeZone: string;
  aiMaxTier: string | null;
  owner: { id: string; name: string; email: string };
  members: { userId: string; name: string; email: string; roles: string[]; status: string }[];
  policy: Record<FeatureKey, boolean>;
}

export async function instituteDetail(orgId: string, db: Db = getDb()): Promise<InstituteDetail> {
  const [org] = await db
    .select({
      id: organizations.id,
      name: organizations.name,
      slug: organizations.slug,
      status: organizations.status,
      type: organizations.type,
      timeZone: organizations.timeZone,
      aiMaxTier: organizations.aiMaxTier,
      ownerId: organizations.ownerId,
      ownerName: users.name,
      ownerEmail: users.email,
    })
    .from(organizations)
    .innerJoin(users, eq(users.id, organizations.ownerId))
    .where(eq(organizations.id, orgId))
    .limit(1);
  if (!org) throw notFound('Institute');
  const [mems, policies] = await Promise.all([
    db
      .select({
        userId: users.id,
        name: users.name,
        email: users.email,
        role: memberships.role,
        status: memberships.status,
      })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(and(eq(memberships.orgId, orgId), sql`${memberships.role} <> 'student'`))
      .orderBy(users.name)
      .limit(500),
    db.select().from(orgFeaturePolicies).where(eq(orgFeaturePolicies.orgId, orgId)),
  ]);
  const byUser = new Map<string, InstituteDetail['members'][number]>();
  for (const m of mems) {
    const row = byUser.get(m.userId) ?? {
      userId: m.userId,
      name: m.name,
      email: m.email,
      roles: [],
      status: m.status,
    };
    row.roles.push(m.role);
    byUser.set(m.userId, row);
  }
  const policy = Object.fromEntries(FEATURE_KEYS.map((k) => [k, true])) as Record<FeatureKey, boolean>;
  for (const p of policies) if (isFeatureKey(p.featureKey)) policy[p.featureKey] = p.allowed;
  return {
    orgId: org.id,
    name: org.name,
    slug: org.slug,
    status: org.status,
    type: org.type,
    timeZone: org.timeZone,
    aiMaxTier: org.aiMaxTier,
    owner: { id: org.ownerId, name: org.ownerName, email: org.ownerEmail },
    members: [...byUser.values()],
    policy,
  };
}

export async function setInstituteStatus(
  ctx: AdminContext,
  input: { orgId: string; status: 'active' | 'suspended' },
): Promise<void> {
  await withTransaction(async (tx) => {
    const [org] = await tx
      .select({ status: organizations.status, type: organizations.type })
      .from(organizations)
      .where(eq(organizations.id, input.orgId))
      .limit(1);
    if (!org || org.type !== 'institute') throw notFound('Institute');
    if (org.status === input.status) return;
    await tx
      .update(organizations)
      .set({ status: input.status, updatedAt: new Date() })
      .where(eq(organizations.id, input.orgId));
    await audit(
      { userId: ctx.userId, orgId: input.orgId },
      input.status === 'suspended' ? 'org.suspended' : 'org.reactivated',
      { type: 'organization', id: input.orgId },
      { status: { from: org.status, to: input.status } },
      { db: tx },
    );
  });
  if (input.status === 'suspended') await sweepAfterAccessChange({ orgId: input.orgId });
}

export async function setInstitutePolicy(
  ctx: AdminContext,
  input: { orgId: string; key: FeatureKey; allowed: boolean },
): Promise<void> {
  await withTransaction(async (tx) => {
    const [org] = await tx
      .select({ type: organizations.type })
      .from(organizations)
      .where(eq(organizations.id, input.orgId))
      .limit(1);
    if (!org || org.type !== 'institute') throw notFound('Institute');
    const [before] = await tx
      .select({ allowed: orgFeaturePolicies.allowed })
      .from(orgFeaturePolicies)
      .where(and(eq(orgFeaturePolicies.orgId, input.orgId), eq(orgFeaturePolicies.featureKey, input.key)))
      .limit(1);
    await tx
      .insert(orgFeaturePolicies)
      .values({ orgId: input.orgId, featureKey: input.key, allowed: input.allowed, updatedById: ctx.userId })
      .onConflictDoUpdate({
        target: [orgFeaturePolicies.orgId, orgFeaturePolicies.featureKey],
        set: { allowed: input.allowed, updatedById: ctx.userId, updatedAt: new Date() },
      });
    await audit(
      { userId: ctx.userId, orgId: input.orgId },
      'org.policy_updated',
      { type: 'organization', id: input.orgId },
      { [input.key]: { from: before?.allowed ?? true, to: input.allowed } },
      { db: tx },
    );
  });
  if (!input.allowed && affectsRecording(input.key)) await sweepAfterAccessChange({ orgId: input.orgId });
}
