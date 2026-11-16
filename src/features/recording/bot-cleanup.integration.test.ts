import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { classes, jobs, recordings } from '@/db/schema';
import { getAdminContext, getInstituteContextById, getTeacherContext } from '@/lib/context';
import { getDb } from '@/lib/db';
import { createTestDb, type TestDb } from '@/lib/db/test-db';
import { setEnvForTests } from '@/lib/env';
import { resetFakeRecall } from '@/lib/recall';
import { actAs, disableUser, makeInstitute, makeTeacher, makeUser, platformOn } from '@/lib/testing';
import { addMember, setTeacherFeatures } from '@/lib/tenancy';
// eslint-disable-next-line no-restricted-imports -- the test drives the core switches that sweep bots
import { setFeatureStatus } from '@/features/_admin/server/features';
// eslint-disable-next-line no-restricted-imports -- the test drives the core switches that sweep bots
import { saveFeatureSelection } from '@/features/_platform/server/account';
// eslint-disable-next-line no-restricted-imports -- the test drives the core switches that sweep bots
import { removeInstituteMember, setInstitutePolicy } from '@/features/_platform/server/institutes';
// eslint-disable-next-line no-restricted-imports -- the test drives scheduling's cancel / reschedule
import { cancelClass, rescheduleClass } from '@/features/scheduling/server/service';
import { reconcileScheduledBot } from './server/bot';
import { ALL_RECORDING_FEATURES, WEBHOOK_SECRET, drainAll, makeClass, makeClassWorld } from './testing';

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
  await platformOn();
  actAs(null);
});

async function botOf(classId: string) {
  const [rec] = await getDb().select().from(recordings).where(eq(recordings.classId, classId));
  if (!rec) throw new Error('no recording');
  return rec;
}

/** A class with a scheduled (pending) bot. */
async function scheduledBot(options: Parameters<typeof makeClassWorld>[0] = {}) {
  const world = await makeClassWorld(options);
  expect(await reconcileScheduledBot(world.cls.id)).toBe('created');
  return world;
}

describe('scheduled bots leave when they are no longer wanted (review #1)', () => {
  it('cancelling a class removes its bot even when the teacher already turned recording off', async () => {
    const { teacher, cls } = await scheduledBot();
    // Recording switched off without the settings page (no sweep): the cancel itself must still remove the bot.
    await setTeacherFeatures(teacher.userId, ['scheduling', 'notifications', 'student_portal']);
    actAs(teacher.user, { workspace: teacher.orgId });
    await cancelClass(await getTeacherContext(), { classId: cls.id, scope: 'one', notifyStudents: false });
    await drainAll();
    expect((await botOf(cls.id)).status).toBe('deleted');
  });

  it('rescheduling moves the bot (scheduling queues the sync for every change)', async () => {
    const { teacher, cls } = await scheduledBot();
    actAs(teacher.user, { workspace: teacher.orgId });
    const later = new Date(cls.startsAt.getTime() + 2 * 86_400_000);
    const date = later.toISOString().slice(0, 10);
    const time = later.toISOString().slice(11, 16);
    await setTeacherFeatures(teacher.userId, ['scheduling', 'notifications', 'student_portal']);
    await rescheduleClass(await getTeacherContext(), {
      classId: cls.id,
      date,
      time,
      durationMin: 50,
      notifyStudents: false,
      allowClashes: true,
    });
    await drainAll();
    // Recording is off now, so the moved class gets no bot at all.
    expect((await botOf(cls.id)).status).toBe('deleted');
  });

  it('a teacher turning recording off in settings sweeps their pending bots', async () => {
    const { teacher, cls } = await scheduledBot();
    await saveFeatureSelection({ userId: teacher.userId, orgId: teacher.orgId }, ['scheduling', 'student_portal']);
    await drainAll();
    expect((await botOf(cls.id)).status).toBe('deleted');
  });

  it('the platform admin turning recording off sweeps every pending bot', async () => {
    const { cls } = await scheduledBot();
    const admin = await makeUser({ platformRole: 'admin' });
    actAs(admin);
    await setFeatureStatus(await getAdminContext(), { key: 'recording', status: 'off' });
    await drainAll();
    expect((await botOf(cls.id)).status).toBe('deleted');
  });

  it('an institute blocking recording, or removing the teacher, sweeps bots there', async () => {
    const owner = await makeTeacher();
    const { orgId } = await makeInstitute(owner.userId);
    const teacher = await makeTeacher({ features: ALL_RECORDING_FEATURES });
    await addMember(orgId, teacher.userId, 'teacher');
    const a = await makeClass({ userId: teacher.userId, orgId }, null);
    expect(await reconcileScheduledBot(a.id)).toBe('created');
    actAs(owner.user);
    await setInstitutePolicy(await getInstituteContextById(orgId), 'recording', false);
    await drainAll();
    expect((await botOf(a.id)).status).toBe('deleted');

    await setInstitutePolicy(await getInstituteContextById(orgId), 'recording', true);
    const b = await makeClass({ userId: teacher.userId, orgId }, null);
    expect(await reconcileScheduledBot(b.id)).toBe('created');
    actAs(owner.user);
    await removeInstituteMember(await getInstituteContextById(orgId), teacher.userId);
    await drainAll();
    expect((await botOf(b.id)).status).toBe('deleted');
  });

  it('the 15-minute reconcile removes bots of teachers who were disabled', async () => {
    const { teacher, cls } = await scheduledBot();
    await disableUser(teacher.userId);
    // A bot for someone without access is never created …
    const other = await makeClass(teacher, null);
    expect(await reconcileScheduledBot(other.id)).toBe('skipped');
    // … and the reconcile sweep removes the one that exists.
    const { sweepPendingBots } = await import('./server/bot');
    expect(await sweepPendingBots({})).toMatchObject({ removed: 1 });
    expect((await botOf(cls.id)).status).toBe('deleted');
  });
});

describe('acting on a colleague\'s class (review #16)', () => {
  it("an institute admin moving a teacher's class syncs the bot as that teacher; class status changes are compare-and-set", async () => {
    const owner = await makeTeacher({ features: ALL_RECORDING_FEATURES });
    const { orgId } = await makeInstitute(owner.userId);
    await addMember(orgId, owner.userId, 'teacher');
    const teacher = await makeTeacher({ features: ALL_RECORDING_FEATURES });
    await addMember(orgId, teacher.userId, 'teacher');
    const cls = await makeClass({ userId: teacher.userId, orgId }, null);
    actAs(owner.user, { workspace: orgId });
    const later = new Date(cls.startsAt.getTime() + 2 * 86_400_000);
    await rescheduleClass(
      await getTeacherContext(),
      { classId: cls.id, date: later.toISOString().slice(0, 10), time: '10:00', durationMin: 50, notifyStudents: false, allowClashes: true },
      { timeZone: 'UTC' },
    );
    const queued = await getDb()
      .select()
      .from(jobs)
      .where(and(eq(jobs.name, 'recording.schedule-bot'), eq(jobs.orgId, orgId)));
    expect(queued.map((j) => j.teacherId)).toEqual([teacher.userId]);
    const [moved] = await getDb().select().from(classes).where(eq(classes.id, cls.id));
    expect(moved?.startsAt.toISOString()).toBe(`${later.toISOString().slice(0, 10)}T10:00:00.000Z`);

    // A webhook-driven status change can't overwrite a cancellation that happened in between.
    const { setClassStatus } = await import('./server/classes');
    await getDb().update(classes).set({ status: 'cancelled' }).where(eq(classes.id, cls.id));
    expect(await setClassStatus({ orgId, classId: cls.id }, 'bot_joining')).toBe(false);
    const [still] = await getDb().select().from(classes).where(eq(classes.id, cls.id));
    expect(still?.status).toBe('cancelled');
  });
});
