import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  jobs,
  memberships,
  notificationPreferences,
  notifications,
  organizations,
  usageEvents,
} from '@/db/schema';
import { audit } from '@/lib/audit';
import { teacherMonthlyCost } from '@/lib/billing';
import { getDb } from '@/lib/db';
import { createTestDb, type TestDb } from '@/lib/db/test-db';
import { notify, unreadCount, markRead } from '@/lib/notifications';
import { actAs, disableUser, makeStudent, makeTeacher, makeUser, platformOn } from '@/lib/testing';
import {
  createBatch,
  ensureTeacher,
  upsertRosterStudent,
  enrollStudent,
  createInstitute,
  linkStudentAccount,
  removeMemberRole,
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
    expect(r).toEqual({ delivered: 1, emailed: 1, suppressed: false, muted: 0 });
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

  it("applies each recipient's preferences: exact type, then whole feature, then the caller's default", async () => {
    const teacher = await makeTeacher({ features: ['assignments', 'notifications', 'student_portal'] });
    await platformOn(['assignments', 'notifications', 'student_portal']);
    const [plain, emailOnly, muted, inAppOnly] = await Promise.all(
      [0, 1, 2, 3].map(() => makeStudent({ orgId: teacher.orgId, teacherId: teacher.userId })),
    );
    await getDb()
      .insert(notificationPreferences)
      .values([
        { userId: emailOnly!.userId, type: 'assignments.graded', inApp: false, email: true },
        { userId: muted!.userId, type: 'assignments', inApp: false, email: false },
        { userId: inAppOnly!.userId, type: 'assignments', inApp: true, email: false },
      ]);
    const before = (await getDb().select().from(jobs).where(eq(jobs.name, 'notifications.send_email'))).length;
    const r = await notify({
      feature: 'assignments',
      type: 'assignments.graded',
      orgId: teacher.orgId,
      teacherId: teacher.userId,
      audience: 'student',
      userIds: [plain!.userId, emailOnly!.userId, muted!.userId, inAppOnly!.userId],
      title: 'Your work was graded',
      href: '/learn/assignments',
      email: { actionLabel: 'See your grade' },
    });
    expect(r).toEqual({ delivered: 2, emailed: 2, suppressed: false, muted: 1 });
    const rows = await getDb().select().from(notifications).where(eq(notifications.title, 'Your work was graded'));
    const byUser = new Map(rows.map((n) => [n.userId, n]));
    expect(byUser.get(plain!.userId)?.emailedAt).toBeInstanceOf(Date);
    expect(byUser.get(inAppOnly!.userId)?.emailedAt).toBeNull();
    expect(byUser.has(emailOnly!.userId)).toBe(false);
    expect(byUser.has(muted!.userId)).toBe(false);
    const queued = await getDb().select().from(jobs).where(eq(jobs.name, 'notifications.send_email'));
    expect(queued.length - before).toBe(2);

    // Opt-in email (byDefault: false): only people who chose email get one.
    const optIn = await notify({
      feature: 'assignments',
      type: 'assignments.graded',
      orgId: teacher.orgId,
      teacherId: teacher.userId,
      audience: 'student',
      userIds: [plain!.userId, emailOnly!.userId],
      title: 'Second',
      email: { byDefault: false },
    });
    expect(optIn).toMatchObject({ delivered: 1, emailed: 1 });

    expect(
      await notify({
        feature: 'assignments',
        type: 'assignments.graded',
        orgId: teacher.orgId,
        teacherId: teacher.userId,
        audience: 'student',
        userIds: [muted!.userId],
        title: 'Nobody',
      }),
    ).toMatchObject({ suppressed: true, reason: 'muted' });
  });
});

describe('notify: who still gets notifications (review #2, #4)', () => {
  it('drops recipients who left the workspace or were disabled, and everything once the teacher lost access', async () => {
    const teacher = await makeTeacher({ features: ['assignments', 'notifications', 'student_portal'] });
    await platformOn(['assignments', 'notifications', 'student_portal']);
    const stays = await makeStudent({ orgId: teacher.orgId, teacherId: teacher.userId });
    const left = await makeStudent({ orgId: teacher.orgId, teacherId: teacher.userId, batchId: stays.batchId });
    const disabled = await makeStudent({ orgId: teacher.orgId, teacherId: teacher.userId, batchId: stays.batchId });
    const outsider = await makeUser();
    await removeMemberRole(teacher.orgId, left.userId, 'student');
    await disableUser(disabled.userId);
    const input = {
      feature: 'assignments' as const,
      type: 'assignments.graded',
      orgId: teacher.orgId,
      teacherId: teacher.userId,
      audience: 'student' as const,
      userIds: [stays.userId, left.userId, disabled.userId, outsider.id],
      title: 'Graded',
      email: true,
    };
    expect(await notify(input)).toMatchObject({ delivered: 1, emailed: 1, suppressed: false });
    expect(await unreadCount(left.userId)).toBe(0);
    expect(await unreadCount(outsider.id)).toBe(0);
    expect(await notify({ ...input, userIds: [left.userId] })).toMatchObject({ suppressed: true, reason: 'no_recipients' });

    await disableUser(teacher.userId);
    expect(await notify(input)).toMatchObject({ suppressed: true, reason: 'feature_off' });
  });

  it("student notifications need the teacher's student portal on", async () => {
    const teacher = await makeTeacher({ features: ['assignments', 'notifications'] });
    await platformOn(['assignments', 'notifications', 'student_portal']);
    const s = await makeStudent({ orgId: teacher.orgId, teacherId: teacher.userId });
    expect(
      await notify({
        feature: 'assignments',
        type: 'assignments.graded',
        orgId: teacher.orgId,
        teacherId: teacher.userId,
        audience: 'student',
        userIds: [s.userId],
        title: 'Graded',
      }),
    ).toMatchObject({ suppressed: true, reason: 'feature_off' });
    expect(await unreadCount(s.userId)).toBe(0);
  });
});

describe('usage + audit + billing', () => {
  it('records platform.signed_in with the person’s main role', async () => {
    const { trackSignIn } = await import('@/lib/auth/server');
    const teacher = await makeTeacher();
    const s = await makeStudent({ orgId: teacher.orgId, teacherId: teacher.userId });
    await trackSignIn(teacher.userId);
    await trackSignIn(s.userId);
    const rows = await getDb().select().from(usageEvents).where(eq(usageEvents.event, 'platform.signed_in'));
    expect(rows.find((r) => r.userId === teacher.userId)).toMatchObject({ role: 'teacher', orgId: teacher.orgId });
    expect(rows.find((r) => r.userId === s.userId)).toMatchObject({ role: 'student' });
  });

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
    await platformOn(['quizzes', 'content_library']); // platform-off features aren't billed
    const teacher = await makeTeacher({ features: ['quizzes', 'content_library'] });
    const cost = await teacherMonthlyCost(teacher.userId);
    expect(cost.lines.map((l) => l.key)).toEqual(['content_library', 'quizzes']);
    expect(cost.totalPaise).toBe(cost.basePaise + cost.featuresPaise);
  });
});
