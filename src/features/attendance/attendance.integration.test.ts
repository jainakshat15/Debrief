import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { attendance, classBatches, notifications, participants, recordings } from '@/db/schema';
import { reconcileScheduledBot } from '@/features/recording';
// eslint-disable-next-line no-restricted-imports -- the recording family's polling entry, used to drive the fake bot
import { syncBot } from '@/features/recording/server/lifecycle';
// eslint-disable-next-line no-restricted-imports -- test helpers of the recording family
import { ALL_RECORDING_FEATURES, WEBHOOK_SECRET, drainAll, makeClassWorld } from '@/features/recording/testing';
import { clearAiFixtures } from '@/lib/ai';
import { getStudentContext, getTeacherContext } from '@/lib/context';
import { getDb } from '@/lib/db';
import { createTestDb, type TestDb } from '@/lib/db/test-db';
import { setEnvForTests } from '@/lib/env';
import { advanceFakeBot, resetFakeRecall } from '@/lib/recall';
import { actAs, makeTeacher, platformOn } from '@/lib/testing';
import {
  confirmParticipantAction,
  exportAttendanceAction,
  markAllPresentAction,
  notifyAbsentAction,
  setAttendanceNoteAction,
  setAttendanceStatusAction,
  undoAttendanceChangesAction,
} from './actions';
import { computeAttendance } from './server/compute';
import { getMyAttendance, getMyClassAttendance, getTeacherAttendance } from './server/service';

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
  setEnvForTests({ RECALL_WEBHOOK_SECRET: WEBHOOK_SECRET, RECALL_PROVIDER: 'fake' });
});
afterAll(async () => {
  setEnvForTests(null);
  await t.close();
});
beforeEach(async () => {
  resetFakeRecall();
  clearAiFixtures();
  await platformOn();
  actAs(null);
});

async function recordedClass(features = ALL_RECORDING_FEATURES) {
  const world = await makeClassWorld({ features, startsInMin: 5 });
  await reconcileScheduledBot(world.cls.id);
  const [rec] = await getDb().select().from(recordings).where(eq(recordings.classId, world.cls.id));
  advanceFakeBot(rec?.recallBotId as string, 'done');
  await syncBot(rec?.id as string);
  await drainAll();
  return { ...world, recordingId: rec?.id as string };
}

describe('automatic attendance', () => {
  it('matches participants to the roster and lets the teacher override, note, undo and export', async () => {
    const { cls, teacher, aarav, sneha } = await recordedClass();
    actAs(teacher.user, { workspace: teacher.orgId });
    const data = await getTeacherAttendance(await getTeacherContext(), cls.id);
    expect(data.rows.map((r) => r.name).sort()).toEqual(['Aarav Patel', 'Sneha Iyer']);
    expect(data.rows.every((r) => r.taken && r.source === 'ai')).toBe(true);
    // fake events: Sneha joined 400 s after the bot → late relative to a class that started then
    expect(data.counts.total).toBe(2);

    expect((await setAttendanceStatusAction({ classId: cls.id, studentId: aarav.studentId, status: 'excused' })).ok).toBe(true);
    expect((await setAttendanceNoteAction({ classId: cls.id, studentId: aarav.studentId, note: 'College interview' })).ok).toBe(true);
    let after = await getTeacherAttendance(await getTeacherContext(), cls.id);
    expect(after.rows.find((r) => r.studentId === aarav.studentId)).toMatchObject({ status: 'excused', source: 'teacher', note: 'College interview' });
    expect(after.editedCount).toBe(1);

    // Recomputing keeps teacher overrides.
    await computeAttendance(cls.id);
    after = await getTeacherAttendance(await getTeacherContext(), cls.id);
    expect(after.rows.find((r) => r.studentId === aarav.studentId)?.status).toBe('excused');

    expect((await undoAttendanceChangesAction({ classId: cls.id })).ok).toBe(true);
    after = await getTeacherAttendance(await getTeacherContext(), cls.id);
    const row = after.rows.find((r) => r.studentId === aarav.studentId);
    expect(row).toMatchObject({ source: 'ai', note: 'College interview' });
    expect(row?.status).toBe(row?.aiStatus);

    expect((await markAllPresentAction({ classId: cls.id })).ok).toBe(true);
    after = await getTeacherAttendance(await getTeacherContext(), cls.id);
    expect(after.rows.every((r) => r.status === 'present')).toBe(true);

    const csv = await exportAttendanceAction({ classId: cls.id });
    expect(csv.ok).toBe(true);
    if (csv.ok) {
      expect(csv.data.csv.split('\n')[0]).toContain('Student,Batch,Status');
      expect(csv.data.csv).toContain('Sneha Iyer');
    }

    // Students see their own row.
    actAs(sneha.user);
    const mine = await getMyClassAttendance(await getStudentContext(), cls.id);
    expect(mine.row?.status).toBe('present');
    const history = await getMyAttendance(await getStudentContext());
    expect(history.rows).toHaveLength(1);
  });

  it('lets the teacher confirm an unmatched participant', async () => {
    const { cls, teacher, aarav, recordingId } = await recordedClass();
    // Make Aarav look unrecognisable and recompute.
    await getDb().update(participants).set({ name: 'iPad (2)', studentId: null, matchMethod: null }).where(and(eq(participants.recordingId, recordingId), eq(participants.name, 'Aarav Patel')));
    await computeAttendance(cls.id);
    actAs(teacher.user, { workspace: teacher.orgId });
    let data = await getTeacherAttendance(await getTeacherContext(), cls.id);
    const unmatched = data.unmatched.find((u) => u.name === 'iPad (2)');
    expect(unmatched).toBeDefined();
    expect(data.rows.find((r) => r.studentId === aarav.studentId)?.status).toBe('absent');
    const res = await confirmParticipantAction({ classId: cls.id, participantId: unmatched?.participantId as string, studentId: aarav.studentId });
    expect(res.ok).toBe(true);
    data = await getTeacherAttendance(await getTeacherContext(), cls.id);
    expect(data.rows.find((r) => r.studentId === aarav.studentId)?.status).not.toBe('absent');
    expect(data.unmatched.find((u) => u.name === 'iPad (2)')).toBeUndefined();
  });

  it('notifies absent students when asked', async () => {
    const { cls, teacher, sneha } = await recordedClass();
    actAs(teacher.user, { workspace: teacher.orgId });
    await setAttendanceStatusAction({ classId: cls.id, studentId: sneha.studentId, status: 'absent' });
    const res = await notifyAbsentAction({ classId: cls.id });
    expect(res.ok).toBe(true);
    // Review #15: asking twice doesn't notify twice.
    actAs(teacher.user, { workspace: teacher.orgId });
    expect((await notifyAbsentAction({ classId: cls.id })).ok).toBe(true);
    const rows = await getDb().select().from(notifications).where(and(eq(notifications.userId, sneha.userId), eq(notifications.type, 'attendance.missed')));
    expect(rows).toHaveLength(1);
  });

  it("a co-teacher of one batch only changes attendance of that batch's students (review #15)", async () => {
    const { cls, teacher, sneha, aarav } = await recordedClass();
    const { createBatch, enrollStudent, addMember } = await import('@/lib/tenancy');
    const { makeTeacher } = await import('@/lib/testing');
    const co = await makeTeacher({ features: ['scheduling', 'recording', 'attendance', 'notifications', 'student_portal'] });
    await addMember(teacher.orgId, co.userId, 'teacher');
    const { batchId: coBatch } = await createBatch({ orgId: teacher.orgId, name: 'Co batch', teacherId: co.userId });
    await enrollStudent({ batchId: coBatch, studentId: sneha.studentId });
    await getDb().insert(classBatches).values({ classId: cls.id, batchId: coBatch, orgId: teacher.orgId });
    actAs(co.user, { workspace: teacher.orgId });
    expect(await setAttendanceStatusAction({ classId: cls.id, studentId: sneha.studentId, status: 'excused' })).toMatchObject({ ok: true });
    actAs(co.user, { workspace: teacher.orgId });
    expect(await setAttendanceStatusAction({ classId: cls.id, studentId: aarav.studentId, status: 'excused' })).toMatchObject({
      ok: false,
      error: { code: 'NOT_FOUND' },
    });
  });
});

describe('gating and tenancy', () => {
  it('computes nothing and blocks actions when attendance is off', async () => {
    const { cls, teacher, aarav } = await recordedClass(['scheduling', 'recording', 'notifications', 'student_portal']);
    expect(await getDb().select().from(attendance).where(eq(attendance.classId, cls.id))).toHaveLength(0);
    expect(await computeAttendance(cls.id)).toEqual({ skipped: 'feature_off' });
    actAs(teacher.user, { workspace: teacher.orgId });
    const res = await setAttendanceStatusAction({ classId: cls.id, studentId: aarav.studentId, status: 'present' });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe('FEATURE_DISABLED');
    actAs(aarav.user);
    await expect(getMyClassAttendance(await getStudentContext(), cls.id)).rejects.toMatchObject({ code: 'FEATURE_DISABLED' });
  });

  it('is blocked at the platform switch', async () => {
    const { cls, teacher, aarav } = await recordedClass();
    await platformOn(['attendance'], 'off');
    actAs(teacher.user, { workspace: teacher.orgId });
    const res = await setAttendanceStatusAction({ classId: cls.id, studentId: aarav.studentId, status: 'present' });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe('FEATURE_DISABLED');
    await platformOn(['attendance'], 'on');
  });

  it('another teacher cannot read or change it', async () => {
    const { cls, aarav } = await recordedClass();
    const other = await makeTeacher({ features: ALL_RECORDING_FEATURES });
    actAs(other.user, { workspace: other.orgId });
    await expect(getTeacherAttendance(await getTeacherContext(), cls.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    const res = await setAttendanceStatusAction({ classId: cls.id, studentId: aarav.studentId, status: 'absent' });
    expect(res.ok).toBe(false);
  });
});
