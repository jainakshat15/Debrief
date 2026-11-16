import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { classInvites, invites } from '@/db/schema';
import { getStudentContext, getTeacherContext } from '@/lib/context';
import { getDb } from '@/lib/db';
import { createTestDb, type TestDb } from '@/lib/db/test-db';
import { actAs, makeInstitute, makeStudent, makeTeacher, makeUser, platformOn } from '@/lib/testing';
import { addMember } from '@/lib/tenancy';
// eslint-disable-next-line no-restricted-imports -- review regression: scheduling classes vs. leaving a batch
import { createClass } from '@/features/scheduling/server/service';
// eslint-disable-next-line no-restricted-imports -- review regression: scheduling classes vs. leaving a batch
import { listStudentClasses, loadStudentClassRow } from '@/features/scheduling/server/queries';
// eslint-disable-next-line no-restricted-imports -- review regression: the student leaves a batch
import { leaveBatchAction } from '@/features/student_portal/actions';
import { acceptInviteAction, inviteMembersAction, revokeMemberInviteAction } from '../actions/institute';
import { removeStudentAction } from '../actions/batches';
import { getOrCreateLinkInvite } from './invites';

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
  await platformOn();
});
afterAll(async () => {
  await t.close();
});
beforeEach(() => actAs(null));

function inDays(days: number) {
  const d = new Date(Date.now() + days * 86_400_000);
  return { date: d.toISOString().slice(0, 10), time: '10:00' };
}

describe('institute invites (review #3)', () => {
  it('only the owner can invite (or revoke an invite for) an admin', async () => {
    const owner = await makeTeacher();
    const { orgId } = await makeInstitute(owner.userId);
    const admin = await makeTeacher();
    await addMember(orgId, admin.userId, 'admin');

    actAs(admin.user);
    expect(await inviteMembersAction({ orgId, emails: ['sneaky@example.com'], role: 'admin' })).toMatchObject({
      ok: false,
      error: { code: 'FORBIDDEN' },
    });
    actAs(admin.user);
    expect(await inviteMembersAction({ orgId, emails: ['teacher@example.com'], role: 'teacher' })).toMatchObject({
      ok: true,
    });

    actAs(owner.user);
    expect(await inviteMembersAction({ orgId, emails: ['new.admin@example.com'], role: 'admin' })).toMatchObject({
      ok: true,
    });
    const [row] = await getDb().select().from(invites).where(eq(invites.email, 'new.admin@example.com'));
    actAs(admin.user);
    expect(await revokeMemberInviteAction({ orgId, inviteId: row?.id ?? '' })).toMatchObject({
      ok: false,
      error: { code: 'FORBIDDEN' },
    });
  });
});

describe('leaving a batch (review #5, #19)', () => {
  it("a student who leaves (or is removed) loses the batch's upcoming classes but keeps other batches' ones", async () => {
    const teacher = await makeTeacher({ features: ['scheduling', 'student_portal'] });
    const s = await makeStudent({ orgId: teacher.orgId, teacherId: teacher.userId });
    const other = await makeStudent({ orgId: teacher.orgId, teacherId: teacher.userId, name: 'Other' });
    actAs(teacher.user, { workspace: teacher.orgId });
    const ctx = await getTeacherContext();
    const one = await createClass(ctx, { title: 'Batch class', ...inDays(3), durationMin: 60, batchIds: [s.batchId] });
    const both = await createClass(ctx, {
      title: 'Joint class',
      ...inDays(4),
      durationMin: 60,
      batchIds: [s.batchId, other.batchId],
      allowClashes: true,
    });
    // s is in other's batch too.
    actAs(teacher.user, { workspace: teacher.orgId });
    const { enrollStudent } = await import('@/lib/tenancy');
    await enrollStudent({ batchId: other.batchId, studentId: s.studentId });
    const classId = one.classIds[0] as string;
    const jointId = both.classIds[0] as string;

    actAs(s.user);
    expect(await leaveBatchAction({ batchId: s.batchId })).toMatchObject({ ok: true });
    actAs(s.user);
    const sctx = await getStudentContext();
    await expect(loadStudentClassRow(sctx, classId)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    const visible = (await listStudentClasses(sctx)).map((c) => c.id);
    expect(visible).not.toContain(classId);
    expect(visible).toContain(jointId);
    const left = await getDb()
      .select()
      .from(classInvites)
      .where(and(eq(classInvites.studentId, s.studentId), eq(classInvites.classId, classId)));
    expect(left).toHaveLength(0);

    // The teacher removing a student does the same.
    actAs(teacher.user, { workspace: teacher.orgId });
    expect(await removeStudentAction({ batchId: other.batchId, studentId: other.studentId })).toMatchObject({ ok: true });
    const otherInvites = await getDb()
      .select()
      .from(classInvites)
      .where(and(eq(classInvites.studentId, other.studentId), eq(classInvites.classId, jointId)));
    expect(otherInvites).toHaveLength(0);
  });

  it("a removed student can't rejoin through the batch's shared link", async () => {
    const teacher = await makeTeacher({ features: ['scheduling', 'student_portal'] });
    const s = await makeStudent({ orgId: teacher.orgId, teacherId: teacher.userId });
    actAs(teacher.user, { workspace: teacher.orgId });
    const link = await getOrCreateLinkInvite(await getTeacherContext(), s.batchId);
    actAs(teacher.user, { workspace: teacher.orgId });
    expect(await removeStudentAction({ batchId: s.batchId, studentId: s.studentId })).toMatchObject({ ok: true });

    actAs(s.user);
    expect(await acceptInviteAction({ token: link.token })).toMatchObject({ ok: false, error: { code: 'FORBIDDEN' } });

    // A newcomer still joins with the same link.
    const newcomer = await makeUser();
    actAs(newcomer);
    expect(await acceptInviteAction({ token: link.token })).toMatchObject({ ok: true });
  });
});
