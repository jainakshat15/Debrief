import 'server-only';
import { and, count, eq, inArray, isNull } from 'drizzle-orm';
import { cookies } from 'next/headers';
import { cache } from 'react';
import {
  batches,
  batchTeachers,
  classes,
  enrollments,
  memberships,
  organizations,
  students,
  teacherProfiles,
  users,
  type MembershipRole,
  type OrgType,
} from '@/db/schema';
import { resolveTeacherAiTier, type AiTier } from '@/lib/ai/tiers';
import { getSession } from '@/lib/auth/session';
import { getDb } from '@/lib/db';
import { DEFAULT_TIME_ZONE } from '@/lib/dates';
import { featureDisabled, forbidden, notFound, unauthenticated } from '@/lib/errors';
import { runDueJobsOnActivity } from '@/lib/jobs/queue';
import { type FeatureScope, resolveEffectiveFeatures, studentFeaturesFor } from '@/lib/features/engine';
import type { FeatureKey } from '@/lib/features/keys';
import type { FeatureResolution } from '@/lib/features/resolve';

/** Cookie holding the teacher's active workspace id (validated against memberships on every request). */
export const ACTIVE_WORKSPACE_COOKIE = 'debrief_ws';

export interface WorkspaceMembership {
  orgId: string;
  orgType: OrgType;
  orgName: string;
  orgSlug: string;
  brandColor: string | null;
  /** All active roles the viewer holds in this workspace. */
  roles: MembershipRole[];
}

export interface Viewer {
  userId: string;
  name: string;
  email: string;
  image: string | null;
  emailVerified: boolean;
  timeZone: string;
  platformRole: 'admin' | null;
  isPlatformAdmin: boolean;
  onboardedAt: Date | null;
  memberships: WorkspaceMembership[];
}

export interface OrgSummary {
  id: string;
  type: OrgType;
  name: string;
  slug: string;
  timeZone: string;
  brandColor: string | null;
  aiMaxTier: string | null;
}

export interface TeacherContext extends FeatureScope {
  kind: 'teacher';
  viewer: Viewer;
  userId: string;
  orgId: string;
  org: OrgSummary;
  roles: MembershipRole[];
  /** Owner or admin of the active workspace. */
  isOrgAdmin: boolean;
  features: ReadonlySet<FeatureKey>;
  /** Full resolution (available set and per-feature reasons) for settings and the feature picker. */
  featureResolution: FeatureResolution;
  /** The teacher's effective AI tier in this workspace. */
  aiTier: AiTier;
  timeZone: string;
}

export interface StudentRoster {
  studentId: string;
  orgId: string;
  orgName: string;
  batchIds: string[];
}

export interface StudentContext extends FeatureScope {
  kind: 'student';
  viewer: Viewer;
  userId: string;
  /** Roster ids of this person across workspaces (all per-student data references these). */
  studentIds: string[];
  rosters: StudentRoster[];
  /** (teacher, workspace) pairs whose batches the student is enrolled in. */
  teachers: { teacherId: string; orgId: string }[];
  /** Union of the student-side features of all their teachers (for nav). Re-check per resource with `requireStudentFeature`. */
  features: ReadonlySet<FeatureKey>;
  /** True when at least one teacher has the student portal on. */
  portal: boolean;
  timeZone: string;
}

export interface InstituteContext {
  kind: 'institute';
  viewer: Viewer;
  userId: string;
  orgId: string;
  org: OrgSummary;
  role: 'owner' | 'admin' | 'platform_admin';
}

export interface AdminContext {
  kind: 'admin';
  viewer: Viewer;
  userId: string;
}

// ---------------------------------------------------------------- viewer

const loadViewer = cache(async (): Promise<Viewer | null> => {
  const session = await getSession();
  if (!session) return null;
  runDueJobsOnActivity();
  return loadViewerById(session.user.id);
});

/** Loads a user with their active workspace memberships (no session involved). Null if missing or disabled. */
async function loadViewerById(userId: string): Promise<Viewer | null> {
  const db = getDb();
  const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!user || user.disabledAt) return null;

  const rows = await db
    .select({
      orgId: organizations.id,
      orgType: organizations.type,
      orgName: organizations.name,
      orgSlug: organizations.slug,
      brandColor: organizations.brandColor,
      orgStatus: organizations.status,
      role: memberships.role,
    })
    .from(memberships)
    .innerJoin(organizations, eq(organizations.id, memberships.orgId))
    .where(and(eq(memberships.userId, user.id), eq(memberships.status, 'active')));

  const byOrg = new Map<string, WorkspaceMembership>();
  for (const r of rows) {
    if (r.orgStatus === 'suspended') continue;
    const m = byOrg.get(r.orgId);
    if (m) m.roles.push(r.role);
    else
      byOrg.set(r.orgId, {
        orgId: r.orgId,
        orgType: r.orgType,
        orgName: r.orgName,
        orgSlug: r.orgSlug,
        brandColor: r.brandColor,
        roles: [r.role],
      });
  }
  // Personal workspace first, then institutes by name.
  const workspaces = [...byOrg.values()].sort((a, b) =>
    a.orgType === b.orgType ? a.orgName.localeCompare(b.orgName) : a.orgType === 'personal' ? -1 : 1,
  );

  return {
    userId: user.id,
    name: user.name,
    email: user.email,
    image: user.image,
    emailVerified: user.emailVerified,
    timeZone: user.timeZone || DEFAULT_TIME_ZONE,
    platformRole: user.platformRole ?? null,
    isPlatformAdmin: user.platformRole === 'admin',
    onboardedAt: user.onboardedAt,
    memberships: workspaces,
  };
}

/** The signed-in user with their workspace memberships, or null. Cached per request. */
export function getOptionalViewer(): Promise<Viewer | null> {
  return loadViewer();
}

/** The signed-in user; throws UNAUTHENTICATED. */
export async function getViewer(): Promise<Viewer> {
  const viewer = await loadViewer();
  if (!viewer) throw unauthenticated();
  return viewer;
}

/** Workspaces where the viewer can teach (has the `teacher` role). */
export function teachingWorkspaces(viewer: Viewer): WorkspaceMembership[] {
  return viewer.memberships.filter((m) => m.roles.includes('teacher'));
}

/** What to fall back on when the active-workspace cookie is missing or no longer valid. */
export interface WorkspaceFallback {
  /** `teacher_profiles.lastActiveOrgId` — the workspace the teacher last switched to. */
  lastActiveOrgId?: string | null;
  /** Teaching activity per workspace (batches taught + classes hosted). */
  activity?: ReadonlyMap<string, number>;
}

/**
 * Picks the active teaching workspace. Pure. Order: the cookie if valid → the last-used workspace (persisted by
 * `setActiveWorkspace`) → the workspace with the most teaching activity (ties keep the personal-first order) →
 * personal → the first teaching workspace. Every candidate is validated against the viewer's `teacher` memberships.
 */
export function pickTeachingWorkspace(
  viewer: Viewer,
  cookieOrgId: string | null,
  fallback: WorkspaceFallback = {},
): WorkspaceMembership | null {
  const teaching = teachingWorkspaces(viewer);
  const byId = (orgId: string | null | undefined) =>
    orgId ? teaching.find((m) => m.orgId === orgId) : undefined;
  return (
    byId(cookieOrgId) ??
    byId(fallback.lastActiveOrgId) ??
    mostActive(teaching, fallback.activity) ??
    teaching.find((m) => m.orgType === 'personal') ??
    teaching[0] ??
    null
  );
}

function mostActive(
  teaching: WorkspaceMembership[],
  activity: ReadonlyMap<string, number> | undefined,
): WorkspaceMembership | undefined {
  if (!activity) return undefined;
  let best: WorkspaceMembership | undefined;
  let bestScore = 0;
  for (const m of teaching) {
    const score = activity.get(m.orgId) ?? 0;
    if (score > bestScore) {
      best = m;
      bestScore = score;
    }
  }
  return best;
}

/** Loads the fallback inputs for `pickTeachingWorkspace` (only needed when the cookie doesn't resolve). */
export async function loadWorkspaceFallback(userId: string): Promise<WorkspaceFallback> {
  const db = getDb();
  const [profileRows, batchRows, classRows] = await Promise.all([
    db
      .select({ lastActiveOrgId: teacherProfiles.lastActiveOrgId })
      .from(teacherProfiles)
      .where(eq(teacherProfiles.userId, userId))
      .limit(1),
    db
      .select({ orgId: batchTeachers.orgId, n: count() })
      .from(batchTeachers)
      .innerJoin(batches, eq(batches.id, batchTeachers.batchId))
      .where(and(eq(batchTeachers.userId, userId), isNull(batches.archivedAt)))
      .groupBy(batchTeachers.orgId),
    db
      .select({ orgId: classes.orgId, n: count() })
      .from(classes)
      .where(eq(classes.teacherId, userId))
      .groupBy(classes.orgId),
  ]);
  const activity = new Map<string, number>();
  for (const r of [...batchRows, ...classRows]) {
    activity.set(r.orgId, (activity.get(r.orgId) ?? 0) + Number(r.n));
  }
  return { lastActiveOrgId: profileRows[0]?.lastActiveOrgId ?? null, activity };
}

async function loadOrgSummary(orgId: string): Promise<OrgSummary | null> {
  const [org] = await getDb()
    .select({
      id: organizations.id,
      type: organizations.type,
      name: organizations.name,
      slug: organizations.slug,
      timeZone: organizations.timeZone,
      brandColor: organizations.brandColor,
      aiMaxTier: organizations.aiMaxTier,
    })
    .from(organizations)
    .where(eq(organizations.id, orgId))
    .limit(1);
  return org ?? null;
}

// ---------------------------------------------------------------- teacher

const loadTeacherContext = cache(async (): Promise<TeacherContext> => {
  const viewer = await getViewer();
  const cookieStore = await cookies();
  const cookieOrgId = cookieStore.get(ACTIVE_WORKSPACE_COOKIE)?.value ?? null;
  const teaching = teachingWorkspaces(viewer);
  // Only hit the database for the fallback when the cookie doesn't name a workspace the viewer teaches in.
  const needsFallback = teaching.length > 1 && !teaching.some((m) => m.orgId === cookieOrgId);
  const fallback = needsFallback ? await loadWorkspaceFallback(viewer.userId) : {};
  const active = pickTeachingWorkspace(viewer, cookieOrgId, fallback);
  if (!active) throw forbidden("You don't teach in any workspace yet.");
  return buildTeacherContext(viewer, active);
});

async function buildTeacherContext(viewer: Viewer, active: WorkspaceMembership): Promise<TeacherContext> {
  const org = await loadOrgSummary(active.orgId);
  if (!org) throw notFound('Workspace');
  const [featureResolution, aiTier] = await Promise.all([
    resolveEffectiveFeatures({ userId: viewer.userId, orgId: org.id }),
    resolveTeacherAiTier(viewer.userId, org.aiMaxTier),
  ]);
  return {
    kind: 'teacher',
    viewer,
    userId: viewer.userId,
    orgId: org.id,
    org,
    roles: active.roles,
    isOrgAdmin: active.roles.includes('owner') || active.roles.includes('admin'),
    features: featureResolution.effective,
    featureResolution,
    aiTier,
    timeZone: viewer.timeZone,
  };
}

/**
 * The teacher's context in their active workspace (cookie validated against memberships; without a valid cookie:
 * the last-used workspace, then the most active one, then personal — see `pickTeachingWorkspace`). Requires the `teacher` role. Cached per request.
 */
export function getTeacherContext(): Promise<TeacherContext> {
  return loadTeacherContext();
}

/** Teacher context for an explicit workspace (e.g. a route with an org param). */
export async function getTeacherContextFor(orgId: string): Promise<TeacherContext> {
  const viewer = await getViewer();
  const m = teachingWorkspaces(viewer).find((w) => w.orgId === orgId);
  if (!m) throw forbidden("You don't teach in this workspace.");
  return buildTeacherContext(viewer, m);
}

/**
 * Teacher context for background work (jobs, webhooks), built from ids instead of the session. Fails with
 * FORBIDDEN when the user no longer teaches in that workspace or the account is disabled, so a job stops instead of
 * acting for someone who lost access. Feature checks and tenancy then work exactly as in a request.
 */
export async function getTeacherContextForJob(teacherId: string, orgId: string): Promise<TeacherContext> {
  const viewer = await loadViewerById(teacherId);
  if (!viewer) throw forbidden('This teacher account is not active.');
  const m = teachingWorkspaces(viewer).find((w) => w.orgId === orgId);
  if (!m) throw forbidden("This teacher doesn't teach in this workspace any more.");
  return buildTeacherContext(viewer, m);
}

/**
 * Sets the active workspace cookie after checking the viewer teaches there, and remembers it as the teacher's
 * last-used workspace (a new device or session opens there too). Call from a server action.
 */
export async function setActiveWorkspace(orgId: string): Promise<void> {
  const viewer = await getViewer();
  if (!teachingWorkspaces(viewer).some((w) => w.orgId === orgId)) {
    throw forbidden("You don't teach in this workspace.");
  }
  await getDb()
    .update(teacherProfiles)
    .set({ lastActiveOrgId: orgId })
    .where(eq(teacherProfiles.userId, viewer.userId));
  const cookieStore = await cookies();
  cookieStore.set(ACTIVE_WORKSPACE_COOKIE, orgId, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 60 * 60 * 24 * 365,
  });
}

// ---------------------------------------------------------------- student

const loadStudentContext = cache(async (): Promise<StudentContext> => {
  const viewer = await getViewer();
  const db = getDb();
  const rosterRows = await db
    .select({ studentId: students.id, orgId: students.orgId, orgName: organizations.name })
    .from(students)
    .innerJoin(organizations, eq(organizations.id, students.orgId))
    .where(and(eq(students.userId, viewer.userId), isNull(students.archivedAt)));
  if (rosterRows.length === 0) throw forbidden("You aren't a student in any batch yet.");

  const studentIds = rosterRows.map((r) => r.studentId);
  const enrollmentRows = await db
    .select({ studentId: enrollments.studentId, batchId: enrollments.batchId, orgId: enrollments.orgId })
    .from(enrollments)
    .innerJoin(batches, eq(batches.id, enrollments.batchId))
    .where(
      and(
        inArray(enrollments.studentId, studentIds),
        eq(enrollments.status, 'active'),
        isNull(batches.archivedAt),
      ),
    );
  const batchIds = [...new Set(enrollmentRows.map((e) => e.batchId))];
  const teacherRows = batchIds.length
    ? await db
        .select({ teacherId: batchTeachers.userId, orgId: batchTeachers.orgId })
        .from(batchTeachers)
        .where(inArray(batchTeachers.batchId, batchIds))
    : [];

  const teachers = dedupe(teacherRows.map((t) => ({ teacherId: t.teacherId, orgId: t.orgId })));
  const perTeacher = await Promise.all(teachers.map((t) => studentFeaturesFor(t)));
  const features = new Set<FeatureKey>();
  let portal = false;
  for (const p of perTeacher) {
    for (const f of p.features) features.add(f);
    portal ||= p.portal;
  }

  return {
    kind: 'student',
    viewer,
    userId: viewer.userId,
    studentIds,
    rosters: rosterRows.map((r) => ({
      studentId: r.studentId,
      orgId: r.orgId,
      orgName: r.orgName,
      batchIds: enrollmentRows.filter((e) => e.studentId === r.studentId).map((e) => e.batchId),
    })),
    teachers,
    features,
    portal,
    timeZone: viewer.timeZone,
  };
});

/** The student's context across all their workspaces. Requires at least one roster entry. Cached per request. */
export function getStudentContext(): Promise<StudentContext> {
  return loadStudentContext();
}

/**
 * Per-resource check for students: the feature must be on for the teacher who owns the resource, and the student
 * must be taught by that teacher in that workspace.
 */
export async function requireStudentFeature(
  ctx: StudentContext,
  key: FeatureKey,
  owner: { teacherId: string; orgId: string },
): Promise<void> {
  if (!ctx.teachers.some((t) => t.teacherId === owner.teacherId && t.orgId === owner.orgId)) {
    throw notFound();
  }
  const { features } = await studentFeaturesFor(owner);
  if (!features.has(key)) throw featureDisabled(key);
}

/** The student's roster id in a workspace (throws NOT_FOUND when they're not on that roster). */
export function studentIdIn(ctx: StudentContext, orgId: string): string {
  const r = ctx.rosters.find((x) => x.orgId === orgId);
  if (!r) throw notFound();
  return r.studentId;
}

// ---------------------------------------------------------------- institute + admin

async function instituteContextFor(viewer: Viewer, org: OrgSummary | null): Promise<InstituteContext> {
  if (!org || org.type !== 'institute') throw notFound('Institute');
  const m = viewer.memberships.find((x) => x.orgId === org.id);
  const role = m?.roles.includes('owner')
    ? 'owner'
    : m?.roles.includes('admin')
      ? 'admin'
      : viewer.isPlatformAdmin
        ? 'platform_admin'
        : null;
  if (!role) throw notFound('Institute');
  return { kind: 'institute', viewer, userId: viewer.userId, orgId: org.id, org, role };
}

const loadInstituteBySlug = cache(async (slug: string): Promise<InstituteContext> => {
  const viewer = await getViewer();
  const [row] = await getDb()
    .select({ id: organizations.id })
    .from(organizations)
    .where(eq(organizations.slug, slug))
    .limit(1);
  return instituteContextFor(viewer, row ? await loadOrgSummary(row.id) : null);
});

/** Institute console context: owner/admin of the institute (or platform admin). */
export function getInstituteContext(slug: string): Promise<InstituteContext> {
  return loadInstituteBySlug(slug);
}

export async function getInstituteContextById(orgId: string): Promise<InstituteContext> {
  const viewer = await getViewer();
  return instituteContextFor(viewer, await loadOrgSummary(orgId));
}

const loadAdminContext = cache(async (): Promise<AdminContext> => {
  const viewer = await getViewer();
  if (!viewer.isPlatformAdmin) throw notFound();
  return { kind: 'admin', viewer, userId: viewer.userId };
});

/** Platform admin context; anyone else gets NOT_FOUND (the console's existence isn't revealed). */
export function getAdminContext(): Promise<AdminContext> {
  return loadAdminContext();
}

function dedupe(list: { teacherId: string; orgId: string }[]) {
  const seen = new Set<string>();
  return list.filter((t) => {
    const k = `${t.teacherId}|${t.orgId}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}
