import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { teacherProfiles } from '@/db/schema';
import { getDb } from '@/lib/db';
import { createTestDb, type TestDb } from '@/lib/db/test-db';
import { actAs, makeInstitute, makeTeacher, platformOn } from '@/lib/testing';
import { addMember, createBatch } from '@/lib/tenancy';
import {
  getTeacherContext,
  loadWorkspaceFallback,
  pickTeachingWorkspace,
  setActiveWorkspace,
  type Viewer,
  type WorkspaceMembership,
} from './index';

function membership(orgId: string, orgType: 'personal' | 'institute', roles: WorkspaceMembership['roles']) {
  return {
    orgId,
    orgType,
    orgName: orgId,
    orgSlug: orgId,
    brandColor: null,
    roles,
  } satisfies WorkspaceMembership;
}

const viewer: Viewer = {
  userId: 'usr_1',
  name: 'T',
  email: 't@example.com',
  image: null,
  emailVerified: true,
  timeZone: 'Asia/Kolkata',
  platformRole: null,
  isPlatformAdmin: false,
  onboardedAt: null,
  memberships: [
    membership('org_personal', 'personal', ['owner', 'teacher']),
    membership('org_a', 'institute', ['teacher']),
    membership('org_b', 'institute', ['teacher']),
    membership('org_student', 'institute', ['student']),
  ],
};

describe('pickTeachingWorkspace (pure)', () => {
  it('prefers a valid cookie', () => {
    expect(pickTeachingWorkspace(viewer, 'org_b', { lastActiveOrgId: 'org_a' })?.orgId).toBe('org_b');
  });

  it('falls back to the last-used workspace when the cookie is missing or invalid', () => {
    expect(pickTeachingWorkspace(viewer, null, { lastActiveOrgId: 'org_a' })?.orgId).toBe('org_a');
    expect(pickTeachingWorkspace(viewer, 'org_gone', { lastActiveOrgId: 'org_a' })?.orgId).toBe('org_a');
  });

  it('ignores a last-used workspace the viewer no longer teaches in', () => {
    const activity = new Map([['org_b', 3]]);
    expect(pickTeachingWorkspace(viewer, null, { lastActiveOrgId: 'org_student', activity })?.orgId).toBe(
      'org_b',
    );
  });

  it('then picks the most active workspace (ties keep personal first), then personal', () => {
    expect(
      pickTeachingWorkspace(viewer, null, {
        activity: new Map([
          ['org_a', 1],
          ['org_b', 4],
        ]),
      })?.orgId,
    ).toBe('org_b');
    expect(
      pickTeachingWorkspace(viewer, null, {
        activity: new Map([
          ['org_personal', 2],
          ['org_a', 2],
        ]),
      })?.orgId,
    ).toBe('org_personal');
    expect(pickTeachingWorkspace(viewer, null, { activity: new Map() })?.orgId).toBe('org_personal');
    expect(pickTeachingWorkspace(viewer, null)?.orgId).toBe('org_personal');
  });

  it('returns null when the viewer teaches nowhere', () => {
    expect(pickTeachingWorkspace({ ...viewer, memberships: [viewer.memberships[3]!] }, null)).toBeNull();
  });
});

describe('active workspace without a cookie (PGlite)', () => {
  let t: TestDb;
  beforeAll(async () => {
    t = await createTestDb();
    await platformOn();
  });
  afterAll(async () => {
    await t.close();
  });
  beforeEach(() => actAs(null));

  it('opens the personal workspace for a teacher with no history', async () => {
    const teacher = await makeTeacher();
    const { orgId: instituteId } = await makeInstitute(teacher.userId);
    await addMember(instituteId, teacher.userId, 'teacher');
    actAs(teacher.user);
    expect((await getTeacherContext()).orgId).toBe(teacher.orgId);
  });

  it('opens the workspace with the most teaching activity', async () => {
    const teacher = await makeTeacher();
    const { orgId: instituteId } = await makeInstitute(teacher.userId);
    await addMember(instituteId, teacher.userId, 'teacher');
    await createBatch({ orgId: instituteId, name: 'Batch A', teacherId: teacher.userId });
    actAs(teacher.user);
    expect((await getTeacherContext()).orgId).toBe(instituteId);
    expect((await loadWorkspaceFallback(teacher.userId)).activity?.get(instituteId)).toBe(1);
  });

  it('remembers the workspace the teacher switched to, across sessions', async () => {
    const teacher = await makeTeacher();
    const { orgId: instituteId } = await makeInstitute(teacher.userId);
    await addMember(instituteId, teacher.userId, 'teacher');
    await createBatch({ orgId: instituteId, name: 'Busy batch', teacherId: teacher.userId });

    actAs(teacher.user);
    await setActiveWorkspace(teacher.orgId);
    const [profile] = await getDb()
      .select({ lastActiveOrgId: teacherProfiles.lastActiveOrgId })
      .from(teacherProfiles)
      .where(eq(teacherProfiles.userId, teacher.userId));
    expect(profile?.lastActiveOrgId).toBe(teacher.orgId);

    // A new session (no cookie) opens the last-used workspace even though the institute is busier.
    actAs(teacher.user);
    expect((await getTeacherContext()).orgId).toBe(teacher.orgId);
    // The cookie still wins when present.
    actAs(teacher.user, { workspace: instituteId });
    expect((await getTeacherContext()).orgId).toBe(instituteId);
  });

  it('refuses to remember a workspace the teacher does not teach in', async () => {
    const teacher = await makeTeacher();
    const other = await makeTeacher();
    actAs(teacher.user);
    await expect(setActiveWorkspace(other.orgId)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    const [profile] = await getDb()
      .select({ lastActiveOrgId: teacherProfiles.lastActiveOrgId })
      .from(teacherProfiles)
      .where(eq(teacherProfiles.userId, teacher.userId));
    expect(profile?.lastActiveOrgId).toBeNull();
  });
});
