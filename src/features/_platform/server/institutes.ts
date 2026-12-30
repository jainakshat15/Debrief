import 'server-only';
import { and, asc, count, eq, inArray, isNull, ne } from 'drizzle-orm';
import {
  batches,
  batchTeachers,
  enrollments,
  files,
  memberships,
  organizations,
  orgFeaturePolicies,
  students,
  teacherFeatures,
  users,
  type MembershipRole,
  type OrgSettings,
} from '@/db/schema';
import { loadAiTiers } from '@/lib/ai/tiers';
import { audit } from '@/lib/audit';
import type { InstituteContext, Viewer } from '@/lib/context';
import { getDb, withTransaction } from '@/lib/db';
import { conflict, forbidden, notFound, validation } from '@/lib/errors';
import { loadPlatformFeatures } from '@/lib/features';
import { AI_FEATURES, FEATURE_CATALOG } from '@/lib/features/catalog';
import { FEATURE_KEYS, type FeatureKey } from '@/lib/features/keys';
import { track } from '@/lib/usage';
import { affectsRecording, sweepAfterAccessChange } from './access-cleanup';
import { addMember, createInstitute, ensureTeacher, removeMemberRole } from '@/lib/tenancy';

/** Slugs that are routes under /institute and can't be institute addresses. */
const RESERVED_SLUGS = new Set(['new', 'join', 'create', 'settings']);

export async function createInstituteFor(
  viewer: Viewer,
  input: { name: string; slug?: string; kind?: string; alsoTeach: boolean },
): Promise<{ orgId: string; slug: string }> {
  if (input.slug && RESERVED_SLUGS.has(input.slug)) throw validation({ slug: ['This address is reserved'] });
  const created = await withTransaction(async (tx) => {
    const result = await createInstitute(
      { name: input.name, ownerId: viewer.userId, slug: input.slug, timeZone: viewer.timeZone },
      tx,
    );
    if (input.kind) {
      await tx
        .update(organizations)
        .set({ settings: { kind: input.kind } })
        .where(eq(organizations.id, result.orgId));
    }
    if (input.alsoTeach) {
      await ensureTeacher(viewer.userId, { db: tx });
      await addMember(result.orgId, viewer.userId, 'teacher', { db: tx });
    }
    await audit(
      { userId: viewer.userId, orgId: result.orgId },
      'institute.created',
      {
        type: 'organization',
        id: result.orgId,
      },
      undefined,
      { db: tx },
    );
    return result;
  });
  await track(
    { kind: 'explicit', userId: viewer.userId, role: 'teacher', orgId: created.orgId, teacherId: null },
    '_platform.institute_created',
  );
  return created;
}

// ---------------------------------------------------------------- overview

export interface InstituteOverview {
  teachers: number;
  admins: number;
  students: number;
  joinedStudents: number;
  batches: number;
  blockedFeatures: number;
}

export async function instituteOverview(ctx: InstituteContext): Promise<InstituteOverview> {
  const db = getDb();
  const [memberRows, studentRows, batchRows, policyRows] = await Promise.all([
    db
      .select({ role: memberships.role, n: count() })
      .from(memberships)
      .where(and(eq(memberships.orgId, ctx.orgId), eq(memberships.status, 'active')))
      .groupBy(memberships.role),
    db
      .select({ userId: students.userId })
      .from(students)
      .where(and(eq(students.orgId, ctx.orgId), isNull(students.archivedAt))),
    db
      .select({ n: count() })
      .from(batches)
      .where(and(eq(batches.orgId, ctx.orgId), isNull(batches.archivedAt))),
    db
      .select({ n: count() })
      .from(orgFeaturePolicies)
      .where(and(eq(orgFeaturePolicies.orgId, ctx.orgId), eq(orgFeaturePolicies.allowed, false))),
  ]);
  const roleCount = (r: MembershipRole) => memberRows.find((m) => m.role === r)?.n ?? 0;
  return {
    teachers: roleCount('teacher'),
    admins: roleCount('admin') + roleCount('owner'),
    students: studentRows.length,
    joinedStudents: studentRows.filter((s) => s.userId).length,
    batches: batchRows[0]?.n ?? 0,
    blockedFeatures: policyRows[0]?.n ?? 0,
  };
}

// ---------------------------------------------------------------- members

export interface InstituteMember {
  userId: string;
  name: string;
  email: string;
  roles: MembershipRole[];
  batchCount: number;
  joinedAt: Date;
}

export async function listInstituteMembers(ctx: InstituteContext): Promise<InstituteMember[]> {
  const db = getDb();
  const rows = await db
    .select({
      userId: users.id,
      name: users.name,
      email: users.email,
      role: memberships.role,
      createdAt: memberships.createdAt,
    })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(
      and(
        eq(memberships.orgId, ctx.orgId),
        eq(memberships.status, 'active'),
        ne(memberships.role, 'student'),
      ),
    )
    .orderBy(asc(users.name));
  const byUser = new Map<string, InstituteMember>();
  for (const r of rows) {
    const m = byUser.get(r.userId);
    if (m) {
      m.roles.push(r.role);
      if (r.createdAt < m.joinedAt) m.joinedAt = r.createdAt;
    } else
      byUser.set(r.userId, {
        userId: r.userId,
        name: r.name,
        email: r.email,
        roles: [r.role],
        batchCount: 0,
        joinedAt: r.createdAt,
      });
  }
  if (byUser.size) {
    const counts = await db
      .select({ userId: batchTeachers.userId, n: count() })
      .from(batchTeachers)
      .innerJoin(batches, eq(batches.id, batchTeachers.batchId))
      .where(
        and(
          eq(batchTeachers.orgId, ctx.orgId),
          inArray(batchTeachers.userId, [...byUser.keys()]),
          isNull(batches.archivedAt),
        ),
      )
      .groupBy(batchTeachers.userId);
    for (const c of counts) {
      const m = byUser.get(c.userId);
      if (m) m.batchCount = c.n;
    }
  }
  return [...byUser.values()];
}

async function requireMember(orgId: string, userId: string) {
  const roles = await getDb()
    .select({ role: memberships.role })
    .from(memberships)
    .where(
      and(eq(memberships.orgId, orgId), eq(memberships.userId, userId), eq(memberships.status, 'active')),
    );
  if (!roles.length) throw notFound('Member');
  return roles.map((r) => r.role);
}

/** Grants or removes the admin role. Only owners can change admins; nobody changes the owner here. */
export async function setMemberAdmin(ctx: InstituteContext, userId: string, admin: boolean): Promise<void> {
  if (ctx.role === 'admin') throw forbidden('Only the owner can change who is an admin.');
  const roles = await requireMember(ctx.orgId, userId);
  if (roles.includes('owner')) throw conflict("The owner's role can't be changed.");
  if (admin) await addMember(ctx.orgId, userId, 'admin');
  else await removeMemberRole(ctx.orgId, userId, 'admin');
  await audit(
    { userId: ctx.userId, orgId: ctx.orgId },
    admin ? 'institute.admin_granted' : 'institute.admin_revoked',
    {
      type: 'user',
      id: userId,
    },
  );
}

/** Removes a teacher/admin from the institute. Their batches and classes stay with the institute. */
export async function removeInstituteMember(ctx: InstituteContext, userId: string): Promise<void> {
  const roles = await requireMember(ctx.orgId, userId);
  if (roles.includes('owner')) throw conflict("The owner can't be removed.");
  if (roles.includes('admin') && ctx.role === 'admin') throw forbidden('Only the owner can remove an admin.');
  if (userId === ctx.userId) throw conflict('Use Settings → Workspaces to leave an institute.');
  await withTransaction(async (tx) => {
    for (const role of ['teacher', 'admin'] as const) await removeMemberRole(ctx.orgId, userId, role, tx);
    await audit(
      { userId: ctx.userId, orgId: ctx.orgId },
      'institute.member_removed',
      { type: 'user', id: userId },
      undefined,
      {
        db: tx,
      },
    );
  });
  await sweepAfterAccessChange({ orgId: ctx.orgId, teacherId: userId });
}

/** A teacher leaves an institute (teacher/admin roles). Owners must transfer ownership first. */
export async function leaveInstitute(viewer: Viewer, orgId: string): Promise<void> {
  const m = viewer.memberships.find((x) => x.orgId === orgId);
  if (!m || m.orgType !== 'institute') throw notFound('Institute');
  if (m.roles.includes('owner')) throw conflict('You own this institute, so you can’t leave it.');
  await withTransaction(async (tx) => {
    for (const role of ['teacher', 'admin'] as const) await removeMemberRole(orgId, viewer.userId, role, tx);
    await audit(
      { userId: viewer.userId, orgId },
      'institute.member_left',
      { type: 'user', id: viewer.userId },
      undefined,
      {
        db: tx,
      },
    );
  });
  await sweepAfterAccessChange({ orgId, teacherId: viewer.userId });
}

// ---------------------------------------------------------------- students (read-only)

export interface InstituteStudent {
  studentId: string;
  name: string;
  email: string;
  hasAccount: boolean;
  batches: string[];
}

export async function listInstituteStudents(ctx: InstituteContext): Promise<InstituteStudent[]> {
  const db = getDb();
  const rows = await db
    .select({ id: students.id, name: students.name, email: students.email, userId: students.userId })
    .from(students)
    .where(and(eq(students.orgId, ctx.orgId), isNull(students.archivedAt)))
    .orderBy(asc(students.name));
  if (!rows.length) return [];
  const enr = await db
    .select({ studentId: enrollments.studentId, batch: batches.name })
    .from(enrollments)
    .innerJoin(batches, eq(batches.id, enrollments.batchId))
    .where(
      and(eq(enrollments.orgId, ctx.orgId), eq(enrollments.status, 'active'), isNull(batches.archivedAt)),
    );
  return rows.map((r) => ({
    studentId: r.id,
    name: r.name,
    email: r.email,
    hasAccount: r.userId !== null,
    batches: enr.filter((e) => e.studentId === r.id).map((e) => e.batch),
  }));
}

// ---------------------------------------------------------------- feature policy

export interface PolicyRow {
  key: FeatureKey;
  name: string;
  description: string;
  category: string;
  /** The platform offers it to this institute (on, or beta with the institute allow-listed). */
  offered: boolean;
  allowed: boolean;
  dependsOn: FeatureKey[];
  /** Teachers here who selected it. */
  teachersUsing: number;
}

export async function loadInstitutePolicy(ctx: InstituteContext): Promise<PolicyRow[]> {
  const db = getDb();
  const [platform, rows, teacherIds] = await Promise.all([
    loadPlatformFeatures(),
    db.select().from(orgFeaturePolicies).where(eq(orgFeaturePolicies.orgId, ctx.orgId)),
    db
      .select({ userId: memberships.userId })
      .from(memberships)
      .where(
        and(
          eq(memberships.orgId, ctx.orgId),
          eq(memberships.role, 'teacher'),
          eq(memberships.status, 'active'),
        ),
      ),
  ]);
  const selections = teacherIds.length
    ? await db
        .select({ key: teacherFeatures.featureKey, n: count() })
        .from(teacherFeatures)
        .where(
          inArray(
            teacherFeatures.userId,
            teacherIds.map((t) => t.userId),
          ),
        )
        .groupBy(teacherFeatures.featureKey)
    : [];
  return FEATURE_KEYS.map((key) => {
    const def = FEATURE_CATALOG[key];
    const state = platform[key];
    const offered =
      AI_FEATURES.includes(key) || // teachers can switch these on with their own AI
      !!state && (state.status === 'on' || (state.status === 'beta' && state.betaOrgIds.includes(ctx.orgId)));
    return {
      key,
      name: def.name,
      description: def.description,
      category: def.category,
      offered,
      allowed: rows.find((r) => r.featureKey === key)?.allowed ?? true,
      dependsOn: [...def.dependsOn],
      teachersUsing: selections.find((s) => s.key === key)?.n ?? 0,
    };
  });
}

/** Allows or blocks a feature for teachers in this institute. Blocking also blocks features that depend on it. */
export async function setInstitutePolicy(
  ctx: InstituteContext,
  feature: FeatureKey,
  allowed: boolean,
): Promise<void> {
  await getDb()
    .insert(orgFeaturePolicies)
    .values({ orgId: ctx.orgId, featureKey: feature, allowed, updatedById: ctx.userId })
    .onConflictDoUpdate({
      target: [orgFeaturePolicies.orgId, orgFeaturePolicies.featureKey],
      set: { allowed, updatedById: ctx.userId, updatedAt: new Date() },
    });
  await audit(
    { userId: ctx.userId, orgId: ctx.orgId },
    'institute.feature_policy_changed',
    {
      type: 'feature',
      id: feature,
    },
    { allowed },
  );
  if (!allowed && affectsRecording(feature)) await sweepAfterAccessChange({ orgId: ctx.orgId });
}

// ---------------------------------------------------------------- settings + branding

export interface InstituteSettingsView {
  orgId: string;
  name: string;
  slug: string;
  timeZone: string;
  brandColor: string | null;
  logoFileId: string | null;
  aiMaxTier: string | null;
  settings: OrgSettings;
  tiers: { key: string; label: string }[];
}

export async function loadInstituteSettings(ctx: InstituteContext): Promise<InstituteSettingsView> {
  const [org] = await getDb().select().from(organizations).where(eq(organizations.id, ctx.orgId)).limit(1);
  if (!org) throw notFound('Institute');
  const tiers = await loadAiTiers();
  return {
    orgId: org.id,
    name: org.name,
    slug: org.slug,
    timeZone: org.timeZone,
    brandColor: org.brandColor,
    logoFileId: org.logoFileId,
    aiMaxTier: org.aiMaxTier,
    settings: org.settings,
    tiers: tiers.map((t) => ({ key: t.key, label: t.label })),
  };
}

export async function updateInstituteSettings(
  ctx: InstituteContext,
  input: { name: string; timeZone: string; kind?: string; aiMaxTier: string | null; botName?: string },
): Promise<void> {
  if (input.aiMaxTier) {
    const tiers = await loadAiTiers();
    if (!tiers.some((t) => t.key === input.aiMaxTier))
      throw validation({ aiMaxTier: ['Pick one of the tiers'] });
  }
  const db = getDb();
  const [org] = await db.select().from(organizations).where(eq(organizations.id, ctx.orgId)).limit(1);
  if (!org) throw notFound('Institute');
  await db
    .update(organizations)
    .set({
      name: input.name,
      timeZone: input.timeZone,
      aiMaxTier: input.aiMaxTier,
      settings: { ...org.settings, kind: input.kind, botName: input.botName },
    })
    .where(eq(organizations.id, ctx.orgId));
  await audit({ userId: ctx.userId, orgId: ctx.orgId }, 'institute.settings_updated', {
    type: 'organization',
    id: ctx.orgId,
  });
}

export async function updateBranding(
  ctx: InstituteContext,
  input: { brandColor: string | null; logoFileId?: string | null },
): Promise<void> {
  const db = getDb();
  if (input.logoFileId) {
    const [file] = await db
      .select({ id: files.id, orgId: files.orgId, purpose: files.purpose, status: files.status })
      .from(files)
      .where(eq(files.id, input.logoFileId))
      .limit(1);
    if (!file || file.orgId !== ctx.orgId || file.purpose !== 'logo')
      throw validation({ logoFileId: ['Upload the logo again'] });
    // Readable by every member of the institute (see manifest.fileAccess).
    await db.update(files).set({ feature: '_platform' }).where(eq(files.id, file.id));
  }
  await db
    .update(organizations)
    .set({
      brandColor: input.brandColor ? input.brandColor.toLowerCase() : null,
      ...(input.logoFileId !== undefined ? { logoFileId: input.logoFileId } : {}),
    })
    .where(eq(organizations.id, ctx.orgId));
  await audit(
    { userId: ctx.userId, orgId: ctx.orgId },
    'institute.branding_updated',
    {
      type: 'organization',
      id: ctx.orgId,
    },
    { brandColor: input.brandColor },
  );
}
