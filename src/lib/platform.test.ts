import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { jobs, memberships, notifications, organizations, usageEvents } from '@/db/schema';
import { audit } from '@/lib/audit';
import { teacherMonthlyCost } from '@/lib/billing';
import { getDb } from '@/lib/db';
import { createTestDb, type TestDb } from '@/lib/db/test-db';
import { notify, unreadCount, markRead } from '@/lib/notifications';
import { actAs, makeStudent, makeTeacher, makeUser, platformOn } from '@/lib/testing';
import {
  createBatch,
  ensureTeacher,
  upsertRosterStudent,
  enrollStudent,
  createInstitute,
  linkStudentAccount,
} from '@/lib/tenancy';
import { track } from '@/lib/usage';
import { dailyActiveUsers, eventsByFeature, usageByTeacher } from '@/lib/usage/query';

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
});
afterAll(async () => {
  await t.close();
});
beforeEach(() => actAs(null));

describe('tenancy', () => {
  it('ensureTeacher is idempotent and creates owner + teacher roles', async () => {
    const user = await makeUser({ name: 'Priya Sharma' });
    const a = await ensureTeacher(user.id);
    const b = await ensureTeacher(user.id);
    expect(a.created).toBe(true);
    expect(b).toEqual({ orgId: a.orgId, created: false });
    const roles = await getDb()
      .select({ role: memberships.role })
      .from(memberships)
      .where(eq(memberships.orgId, a.orgId));
    expect(roles.map((r) => r.role).sort()).toEqual(['owner', 'teacher']);
    const [org] = await getDb().select().from(organizations).where(eq(organizations.id, a.orgId));
    expect(org).toMatchObject({ type: 'personal', slug: expect.stringMatching(/^priya-sharma/) });
  });

  it('linking a roster entry makes the student a member of the teacher’s workspace', async () => {
    const teacher = await makeTeacher();
    const student = await makeUser();
    const { studentId } = await upsertRosterStudent({
      orgId: teacher.orgId,
      name: 'S',
      email: student.email.toUpperCase(),
    });
    const again = await upsertRosterStudent({ orgId: teacher.orgId, name: 'S', email: student.email });
    expect(again).toEqual({ studentId, created: false });
    await linkStudentAccount({ studentId, userId: student.id });
    const rows = await getDb().select().from(memberships).where(eq(memberships.userId, student.id));
    expect(rows).toMatchObject([{ orgId: teacher.orgId, role: 'student' }]);
  });

  it('enrollment rejects students from another workspace', async () => {
    const a = await makeTeacher();
    const b = await makeTeacher();
    const { batchId } = await createBatch({ orgId: a.orgId, name: 'A1', teacherId: a.userId });
    const { studentId } = await upsertRosterStudent({ orgId: b.orgId, name: 'X', email: 'x@other.example' });
    await expect(enrollStudent({ batchId, studentId })).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('institute slugs are unique', async () => {
    const owner = await makeUser();
    await createInstitute({ name: 'Northwind', slug: 'northwind', ownerId: owner.id });
    await expect(
      createInstitute({ name: 'Northwind 2', slug: 'northwind', ownerId: owner.id }),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
  });
});

describe('notify', () => {
  it('writes in-app rows and queues emails only when the feature and notifications are on', async () => {
    const teacher = await makeTeacher({ features: ['assignments', 'notifications', 'student_portal'] });
    await platformOn(['assignments', 'notifications', 'student_portal']);
    const s = await makeStudent({ orgId: teacher.orgId, teacherId: teacher.userId });
    const r = await notify({
      feature: 'assignments',
      type: 'assignments.graded',
      orgId: teacher.orgId,
      teacherId: teacher.userId,
      audience: 'student',
      userIds: [s.userId, s.userId],
      title: 'Your work was graded',
      href: '/learn/work',
      email: true,
    });
    expect(r).toEqual({ delivered: 1, emailed: 1, suppressed: false });
    expect(await unreadCount(s.userId)).toBe(1);
    const queued = await getDb().select().from(jobs).where(eq(jobs.name, 'notifications.send_email'));
    expect(queued).toHaveLength(1);
    expect(queued[0]).toMatchObject({ teacherId: teacher.userId, feature: 'notifications' });
    expect(await markRead(s.userId)).toBe(1);
    expect(await unreadCount(s.userId)).toBe(0);
  });

  it('is suppressed when the emitting feature or notifications are off', async () => {
    const teacher = await makeTeacher({ features: ['assignments'] });
    await platformOn(['assignments', 'notifications']);
    const base = {
      type: 'x.y',
      orgId: teacher.orgId,
      teacherId: teacher.userId,
      audience: 'teacher' as const,
      userIds: [teacher.userId],
      title: 't',
    };
    expect(await notify({ ...base, feature: 'quizzes' })).toMatchObject({
      suppressed: true,
      reason: 'feature_off',
    });
    expect(await notify({ ...base, feature: 'assignments' })).toMatchObject({
      suppressed: true,
      reason: 'notifications_off',
    });
    const rows = await getDb().select().from(notifications).where(eq(notifications.userId, teacher.userId));
    expect(rows).toHaveLength(0);
  });
});

describe('usage + audit + billing', () => {
  it('tracks events and aggregates them for the dashboard', async () => {
    const teacher = await makeTeacher({ features: ['quizzes', 'content_library', 'student_portal'] });
    const s = await makeStudent({ orgId: teacher.orgId, teacherId: teacher.userId });
    await track({ kind: 'teacher', userId: teacher.userId, orgId: teacher.orgId }, 'quizzes.created', {
      n: 1,
    });
    await track(
      { kind: 'student', userId: s.userId },
      'quizzes.attempt_submitted',
      {},
      { orgId: teacher.orgId, teacherId: teacher.userId },
    );
    await track({ kind: 'teacher', userId: teacher.userId, orgId: teacher.orgId }, 'Bad Name');
    const range = { from: new Date(Date.now() - 86_400_000), to: new Date(Date.now() + 60_000) };
    const byFeature = await eventsByFeature(range, { teacherId: teacher.userId });
    expect(byFeature).toEqual([{ feature: 'quizzes', events: 2, quantity: 2 }]);
    const dau = await dailyActiveUsers(range, 'student', { teacherId: teacher.userId });
    expect(dau.reduce((n, d) => n + d.count, 0)).toBe(1);
    const perTeacher = await usageByTeacher(range, { orgId: teacher.orgId });
    expect(perTeacher[0]).toMatchObject({ teacherId: teacher.userId, events: 2, activeStudents: 1 });
    const all = await getDb().select().from(usageEvents).where(eq(usageEvents.teacherId, teacher.userId));
    expect(all.every((e) => e.event !== 'Bad Name')).toBe(true);
  });

  it('records audit entries', async () => {
    const admin = await makeUser({ platformRole: 'admin' });
    await expect(
      audit(
        { userId: admin.id },
        'feature.status_changed',
        { type: 'feature', id: 'quizzes' },
        { from: 'beta', to: 'on' },
      ),
    ).resolves.toBeUndefined();
  });

  it('computes a teacher’s monthly cost from their selection', async () => {
    const teacher = await makeTeacher({ features: ['quizzes', 'content_library'] });
    const cost = await teacherMonthlyCost(teacher.userId);
    expect(cost.lines.map((l) => l.key)).toEqual(['content_library', 'quizzes']);
    expect(cost.totalPaise).toBe(cost.basePaise + cost.featuresPaise);
  });
});
