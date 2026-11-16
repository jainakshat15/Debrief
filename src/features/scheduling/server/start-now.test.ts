import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { classes, jobs, memberships, notifications, recordings } from '@/db/schema';
import { getDb } from '@/lib/db';
import { createTestDb, type TestDb } from '@/lib/db/test-db';
import { addDays, toDateKey } from '@/lib/dates';
import { setEnvForTests } from '@/lib/env';
import type { FeatureKey } from '@/lib/features/keys';
import { drainJobs } from '@/lib/jobs';
import { getFakeRecall, resetFakeRecall } from '@/lib/recall';
import { actAs, makeStudent, makeTeacher, platformOn } from '@/lib/testing';
import { setTeacherFeatures } from '@/lib/tenancy';
import { jobRegistry } from '@/features/jobs';
import { scheduleClassAction, startClassNowAction } from '../actions';

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
  setEnvForTests({ RECALL_PROVIDER: 'fake' });
});
afterAll(async () => {
  setEnvForTests(null);
  await t.close();
});
beforeEach(async () => {
  resetFakeRecall();
  actAs(null);
  await platformOn();
});

const FEATURES: FeatureKey[] = ['scheduling', 'notifications', 'student_portal', 'recording'];
const inDays = (n: number) => toDateKey(addDays(new Date(), n), 'Asia/Kolkata');

async function scheduled(features: FeatureKey[] = FEATURES) {
  const teacher = await makeTeacher({ features, name: 'Priya Sharma' });
  const s = await makeStudent({ orgId: teacher.orgId, teacherId: teacher.userId, name: 'Aarav Patel' });
  actAs(teacher.user);
  const res = await scheduleClassAction({
    title: 'Graphs II',
    batchIds: [s.batchId],
    date: inDays(2),
    time: '18:00',
    durationMin: 45,
    meetingUrl: 'https://meet.google.com/abc-defg-hij',
  });
  if (!res.ok) throw new Error(res.error.message);
  const classId = res.data.classIds[0] ?? '';
  // Run what scheduling queued (the bot for the planned time, invites).
  await drainJobs(jobRegistry, { max: 100 });
  return { teacher, s, classId };
}

const classRow = async (id: string) => (await getDb().select().from(classes).where(eq(classes.id, id)))[0];

describe('Start class now', () => {
  it('moves the start to now, keeps the status machine, sends the bot now and tells the students', async () => {
    const { teacher, s, classId } = await scheduled();
    const before = Date.now();
    const r = await startClassNowAction({ classId });
    if (!r.ok) throw new Error(r.error.message);
    expect(r.data).toMatchObject({ botRequested: true, notified: 1 });
    const cls = await classRow(classId);
    expect(cls?.status).toBe('scheduled');
    expect(cls?.durationMin).toBe(45);
    expect(cls!.startsAt.getTime()).toBeGreaterThanOrEqual(before - 1000);
    expect(cls!.startsAt.getTime()).toBeLessThanOrEqual(Date.now());
    const notes = await getDb().select().from(notifications).where(eq(notifications.userId, s.userId));
    expect(notes.map((n) => n.type)).toContain('scheduling.started');

    // The bot job is queued as the class's teacher in its workspace and joins now (no join time).
    const queued = (await getDb().select().from(jobs)).filter(
      (j) => j.name === 'recording.schedule-bot' && j.status === 'queued' && JSON.stringify(j.payload).includes(classId),
    );
    expect(queued[0]).toMatchObject({ orgId: teacher.orgId, teacherId: teacher.userId });
    await drainJobs(jobRegistry, { max: 100 });
    const recs = await getDb().select().from(recordings).where(eq(recordings.classId, classId));
    const live = recs.filter((x) => x.status !== 'deleted');
    expect(live).toHaveLength(1);
    expect(live[0]?.joinAt).toBeNull();
    expect(getFakeRecall().bots.size).toBeGreaterThanOrEqual(1);

    // Started already: a second click is refused.
    expect(await startClassNowAction({ classId })).toMatchObject({ ok: false, error: { code: 'CONFLICT' } });
  });

  it('starts without a bot when recording is off', async () => {
    const { classId } = await scheduled(['scheduling', 'notifications', 'student_portal']);
    const r = await startClassNowAction({ classId, notifyStudents: false });
    expect(r).toMatchObject({ ok: true, data: { botRequested: false, notified: 0 } });
    await drainJobs(jobRegistry, { max: 100 });
    expect(await getDb().select().from(recordings).where(eq(recordings.classId, classId))).toHaveLength(0);
  });

  it('never sends a bot for a teacher who lost access (the scheduled one is removed)', async () => {
    const { teacher, classId } = await scheduled();
    await getDb().delete(jobs);
    expect(await startClassNowAction({ classId })).toMatchObject({ ok: true });
    await getDb().delete(memberships).where(eq(memberships.userId, teacher.userId));
    await drainJobs(jobRegistry, { max: 100 });
    const [job] = (await getDb().select().from(jobs)).filter((j) => j.name === 'recording.schedule-bot');
    // recording.schedule-bot is an alwaysRun cleanup job: it gates creating a bot itself and removes the pending one.
    expect(job).toMatchObject({ status: 'succeeded', result: { outcome: 'removed' } });
    const recs = await getDb().select().from(recordings).where(eq(recordings.classId, classId));
    expect(recs.every((x) => x.status === 'deleted')).toBe(true);
  });

  it('is gated, tenant-scoped and only for upcoming classes', async () => {
    const { teacher, classId } = await scheduled();
    const other = await makeTeacher({ features: FEATURES });
    actAs(other.user);
    expect(await startClassNowAction({ classId })).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    await setTeacherFeatures(teacher.userId, ['notifications', 'student_portal']);
    actAs(teacher.user);
    expect(await startClassNowAction({ classId })).toMatchObject({ ok: false, error: { code: 'FEATURE_DISABLED' } });
    await setTeacherFeatures(teacher.userId, FEATURES);
    await getDb().update(classes).set({ status: 'cancelled' }).where(eq(classes.id, classId));
    expect(await startClassNowAction({ classId })).toMatchObject({ ok: false, error: { code: 'CONFLICT' } });
  });
});
