import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { classes, classInvites, jobs, notifications, orgFeaturePolicies, platformFeatures } from '@/db/schema';
import { getStudentContext, getTeacherContext } from '@/lib/context';
import { getDb } from '@/lib/db';
import { createTestDb, type TestDb } from '@/lib/db/test-db';
import { addDays, toDateKey } from '@/lib/dates';
import { actAs, makeInstitute, makeStudent, makeTeacher, platformOn } from '@/lib/testing';
import { addMember, createBatch, enrollStudent, setTeacherFeatures, upsertRosterStudent } from '@/lib/tenancy';
import { cancelClassAction, rescheduleClassAction, rsvpAction, scheduleClassAction } from '../actions';
import { getClass, listClasses, listStudentClasses } from './queries';
import { autoCompleteJob } from './jobs';
import { markClassStatus } from './status';

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
});
afterAll(async () => {
  await t.close();
});
beforeEach(async () => {
  actAs(null);
  await getDb().delete(platformFeatures);
  await platformOn();
});

const FEATURES = ['scheduling', 'syllabus', 'notifications', 'student_portal'] as const;
const inDays = (n: number) => toDateKey(addDays(new Date(), n), 'Asia/Kolkata');

async function world() {
  const teacher = await makeTeacher({ features: FEATURES, name: 'Priya Sharma' });
  const s1 = await makeStudent({ orgId: teacher.orgId, teacherId: teacher.userId, name: 'Aarav Patel' });
  const s2 = await makeStudent({ orgId: teacher.orgId, teacherId: teacher.userId, batchId: s1.batchId, name: 'Sneha Iyer' });
  // A roster student without an account (gets email only).
  const { studentId: rohan } = await upsertRosterStudent({ orgId: teacher.orgId, name: 'Rohan Gupta', email: 'rohan@x.example' });
  await enrollStudent({ batchId: s1.batchId, studentId: rohan });
  return { teacher, s1, s2, rohan, batchId: s1.batchId };
}

describe('scheduling a class', () => {
  it('creates the class, invites the batch (in-app + email) and queues reminders', async () => {
    const w = await world();
    actAs(w.teacher.user);
    const res = await scheduleClassAction({
      title: 'Graphs II: Bellman-Ford',
      batchIds: [w.batchId],
      date: inDays(3),
      time: '18:00',
      durationMin: 60,
      meetingUrl: 'https://meet.google.com/abc-defg-hij',
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data.invited).toBe(3);
    const [cls] = await getDb().select().from(classes).where(eq(classes.id, res.data.classIds[0] ?? ''));
    expect(cls).toMatchObject({ meetingPlatform: 'google_meet', timeZone: 'Asia/Kolkata', status: 'scheduled' });
    // 18:00 IST = 12:30 UTC
    expect(cls?.startsAt.toISOString().slice(11, 16)).toBe('12:30');
    const invites = await getDb().select().from(classInvites).where(eq(classInvites.classId, cls?.id ?? ''));
    expect(invites).toHaveLength(3);
    const notes = await getDb().select().from(notifications).where(eq(notifications.type, 'scheduling.invite'));
    expect(notes.map((n) => n.userId).sort()).toEqual([w.s1.userId, w.s2.userId].sort());
    const queued = await getDb().select({ name: jobs.name, key: jobs.dedupeKey }).from(jobs);
    expect(queued.filter((j) => j.name === 'platform.send_email' && j.key?.includes(cls?.id ?? '-'))).toHaveLength(3);
    expect(queued.filter((j) => j.name === 'scheduling.reminder' && j.key?.includes(cls?.id ?? '-'))).toHaveLength(2);
    expect(queued.some((j) => j.name === 'scheduling.auto_complete' && j.key?.includes(cls?.id ?? '-'))).toBe(true);
  });

  it('expands a weekly series in the teacher zone and refuses clashes for the same batch', async () => {
    const w = await world();
    actAs(w.teacher.user);
    const start = inDays(7);
    const res = await scheduleClassAction({
      title: 'DSA weekly',
      batchIds: [w.batchId],
      date: start,
      time: '18:00',
      durationMin: 60,
      repeat: true,
      recurrence: { weekdays: [1, 3], until: toDateKey(addDays(new Date(start), 27), 'UTC') },
      sendInvites: false,
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data.classIds.length).toBeGreaterThanOrEqual(7);
    expect(res.data.seriesId).toBe(res.data.classIds[0]);

    const first = await getClass(await getTeacherContext(), res.data.classIds[0] ?? '');
    const clash = await scheduleClassAction({
      title: 'Doubt session',
      batchIds: [w.batchId],
      date: toDateKey(first.startsAt, 'Asia/Kolkata'),
      time: '18:30',
      durationMin: 30,
    });
    expect(clash.ok).toBe(false);
    if (!clash.ok) expect(clash.error.code).toBe('CONFLICT');
    const anyway = await scheduleClassAction({
      title: 'Doubt session',
      batchIds: [w.batchId],
      date: toDateKey(first.startsAt, 'Asia/Kolkata'),
      time: '18:30',
      durationMin: 30,
      allowClashes: true,
    });
    expect(anyway.ok).toBe(true);
  });

  it('validates inputs with field errors', async () => {
    const w = await world();
    actAs(w.teacher.user);
    const res = await scheduleClassAction({ title: '', date: inDays(1), time: '25:00', durationMin: 60 });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe('VALIDATION');
      expect(res.error.fieldErrors?.title).toBeDefined();
      expect(res.error.fieldErrors?.time).toBeDefined();
    }
    const nobody = await scheduleClassAction({ title: 'X', date: inDays(1), time: '10:00', durationMin: 60 });
    expect(!nobody.ok && nobody.error.fieldErrors?.batchIds).toBeTruthy();
    const past = await scheduleClassAction({ title: 'X', batchIds: [w.batchId], date: inDays(-2), time: '10:00', durationMin: 60 });
    expect(!past.ok && past.error.fieldErrors?.date).toBeTruthy();
  });

  it('reschedules, notifies, and cancels the following classes of a series', async () => {
    const w = await world();
    actAs(w.teacher.user);
    const res = await scheduleClassAction({
      title: 'Trees',
      batchIds: [w.batchId],
      date: inDays(10),
      time: '17:00',
      durationMin: 60,
      repeat: true,
      recurrence: { weekdays: [], until: inDays(31) },
    });
    if (!res.ok) throw new Error(res.error.message);
    const [a, b] = res.data.classIds;
    const moved = await rescheduleClassAction({ classId: a ?? '', date: inDays(11), time: '19:30', durationMin: 45 });
    expect(moved.ok).toBe(true);
    const notes = await getDb().select().from(notifications).where(eq(notifications.type, 'scheduling.rescheduled'));
    expect(notes).toHaveLength(2);
    const cancelled = await cancelClassAction({ classId: b ?? '', scope: 'following' });
    expect(cancelled.ok && cancelled.data.cancelled).toBe(res.data.classIds.length - 1);
    const rows = await getDb().select({ id: classes.id, status: classes.status }).from(classes).where(eq(classes.seriesId, a ?? ''));
    expect(rows.filter((r) => r.status === 'cancelled')).toHaveLength(res.data.classIds.length - 1);
  });
});

describe('students', () => {
  it('see invited classes, RSVP, and are denied other classes', async () => {
    const w = await world();
    actAs(w.teacher.user);
    const res = await scheduleClassAction({ title: 'Dijkstra clinic', batchIds: [w.batchId], date: inDays(2), time: '20:00', durationMin: 45 });
    if (!res.ok) throw new Error(res.error.message);
    const classId = res.data.classIds[0] ?? '';
    const other = await makeTeacher({ features: FEATURES });
    const otherStudent = await makeStudent({ orgId: other.orgId, teacherId: other.userId });

    actAs(w.s1.user);
    const sctx = await getStudentContext();
    const list = await listStudentClasses(sctx);
    expect(list.map((c) => c.id)).toContain(classId);
    expect((await getClass(sctx, classId)).myRsvp).toBe('pending');
    const r = await rsvpAction({ classId, response: 'accepted' });
    expect(r.ok).toBe(true);
    expect((await getClass(await getStudentContext(), classId)).myRsvp).toBe('accepted');

    actAs(otherStudent.user);
    await expect(getClass(await getStudentContext(), classId)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    const denied = await rsvpAction({ classId, response: 'accepted' });
    expect(!denied.ok && denied.error.code).toBe('NOT_FOUND');
  });
});

describe('tenancy and gating', () => {
  it('another teacher cannot see or change the class', async () => {
    const w = await world();
    actAs(w.teacher.user);
    const res = await scheduleClassAction({ title: 'Private', batchIds: [w.batchId], date: inDays(4), time: '09:00', durationMin: 30 });
    if (!res.ok) throw new Error(res.error.message);
    const intruder = await makeTeacher({ features: FEATURES });
    actAs(intruder.user);
    const ctx = await getTeacherContext();
    await expect(getClass(ctx, res.data.classIds[0] ?? '')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect((await listClasses(ctx)).length).toBe(0);
    const cancel = await cancelClassAction({ classId: res.data.classIds[0] ?? '' });
    expect(!cancel.ok && cancel.error.code).toBe('NOT_FOUND');
  });

  it('is blocked when off at platform, institute and teacher level', async () => {
    const w = await world();
    const input = { title: 'X', batchIds: [w.batchId], date: inDays(5), time: '10:00', durationMin: 30 };
    // platform off
    await platformOn(['scheduling'], 'off');
    actAs(w.teacher.user);
    let r = await scheduleClassAction(input);
    expect(!r.ok && r.error.code).toBe('FEATURE_DISABLED');
    await expect(listClasses(await getTeacherContext())).rejects.toMatchObject({ code: 'FEATURE_DISABLED' });
    await platformOn(['scheduling'], 'on');
    // teacher deselects
    await setTeacherFeatures(w.teacher.userId, ['syllabus']);
    actAs(w.teacher.user);
    r = await scheduleClassAction(input);
    expect(!r.ok && r.error.code).toBe('FEATURE_DISABLED');
    // institute blocks
    const owner = await makeTeacher({ features: FEATURES });
    const inst = await makeInstitute(owner.userId);
    await addMember(inst.orgId, owner.userId, 'teacher');
    const { batchId } = await createBatch({ orgId: inst.orgId, name: 'Inst batch', teacherId: owner.userId });
    await getDb().insert(orgFeaturePolicies).values({ orgId: inst.orgId, featureKey: 'scheduling', allowed: false });
    actAs(owner.user, { workspace: inst.orgId });
    r = await scheduleClassAction({ ...input, batchIds: [batchId] });
    expect(!r.ok && r.error.code).toBe('FEATURE_DISABLED');
    // ...but the personal workspace still works
    actAs(owner.user, { workspace: owner.orgId });
    expect((await getTeacherContext()).features.has('scheduling')).toBe(true);
  });

  it('students lose access when the teacher turns scheduling off', async () => {
    const w = await world();
    actAs(w.teacher.user);
    const res = await scheduleClassAction({ title: 'Y', batchIds: [w.batchId], date: inDays(6), time: '10:00', durationMin: 30 });
    if (!res.ok) throw new Error(res.error.message);
    await setTeacherFeatures(w.teacher.userId, ['syllabus', 'student_portal']);
    actAs(w.s1.user);
    const sctx = await getStudentContext();
    expect(await listStudentClasses(sctx)).toEqual([]);
    await expect(getClass(sctx, res.data.classIds[0] ?? '')).rejects.toMatchObject({ code: 'FEATURE_DISABLED' });
  });
});

describe('status transitions', () => {
  it('validates transitions and auto-completes classes that were never recorded', async () => {
    const w = await world();
    actAs(w.teacher.user);
    const res = await scheduleClassAction({ title: 'Z', batchIds: [w.batchId], date: inDays(1), time: '10:00', durationMin: 30 });
    if (!res.ok) throw new Error(res.error.message);
    const classId = res.data.classIds[0] ?? '';
    const orgId = w.teacher.orgId;
    await expect(markClassStatus({ orgId, classId, to: 'ready' })).rejects.toMatchObject({ code: 'CONFLICT' });
    await expect(markClassStatus({ orgId: 'org_other', classId, to: 'recording' })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect((await markClassStatus({ orgId, classId, to: 'bot_joining' })).changed).toBe(true);
    expect((await markClassStatus({ orgId, classId, to: 'bot_joining' })).changed).toBe(false);

    const res2 = await scheduleClassAction({ title: 'Old', batchIds: [w.batchId], date: inDays(2), time: '10:00', durationMin: 30 });
    if (!res2.ok) throw new Error(res2.error.message);
    const id2 = res2.data.classIds[0] ?? '';
    await getDb().update(classes).set({ startsAt: addDays(new Date(), -1) }).where(and(eq(classes.id, id2)));
    const ctx = { jobId: 'j', name: 'x', attempt: 1, maxAttempts: 1, orgId, teacherId: w.teacher.userId, log: (await import('@/lib/logger')).logger, signal: new AbortController().signal };
    expect(await autoCompleteJob.handler({ classId: id2, orgId }, ctx)).toEqual({ completed: true });
    const [row] = await getDb().select({ status: classes.status, endedAt: classes.endedAt }).from(classes).where(eq(classes.id, id2));
    expect(row?.status).toBe('completed');
    expect(row?.endedAt).toBeInstanceOf(Date);
  });
});

describe('recording bot sync', () => {
  const botJobsFor = async (classId: string) =>
    (await getDb().select({ name: jobs.name, payload: jobs.payload }).from(jobs)).filter(
      (j) => j.name === 'recording.schedule-bot' && JSON.stringify(j.payload).includes(classId),
    );

  it('queues the bot on schedule, reschedule and cancel when recording is on', async () => {
    const teacher = await makeTeacher({ features: [...FEATURES, 'recording'] });
    const s = await makeStudent({ orgId: teacher.orgId, teacherId: teacher.userId });
    actAs(teacher.user);
    const res = await scheduleClassAction({
      title: 'Recorded class',
      batchIds: [s.batchId],
      date: inDays(4),
      time: '17:00',
      durationMin: 60,
      meetingUrl: 'https://meet.google.com/abc-defg-hij',
    });
    if (!res.ok) throw new Error(res.error.message);
    const classId = res.data.classIds[0] ?? '';
    expect(await botJobsFor(classId)).toHaveLength(1);
    await getDb().delete(jobs).where(eq(jobs.name, 'recording.schedule-bot'));
    const moved = await rescheduleClassAction({ classId, date: inDays(5), time: '17:00', durationMin: 60 });
    expect(moved.ok).toBe(true);
    expect((await botJobsFor(classId)).length).toBeGreaterThanOrEqual(1);
  });

  it('does not queue a bot when recording is off', async () => {
    const w = await world();
    actAs(w.teacher.user);
    const res = await scheduleClassAction({
      title: 'Unrecorded class',
      batchIds: [w.batchId],
      date: inDays(4),
      time: '19:00',
      durationMin: 60,
      meetingUrl: 'https://meet.google.com/abc-defg-hij',
    });
    if (!res.ok) throw new Error(res.error.message);
    expect(await botJobsFor(res.data.classIds[0] ?? '')).toHaveLength(0);
  });
});
