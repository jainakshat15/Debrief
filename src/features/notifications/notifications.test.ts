import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { jobs, notifications } from '@/db/schema';
import { getDb } from '@/lib/db';
import { createTestDb, type TestDb } from '@/lib/db/test-db';
import type { FeatureKey } from '@/lib/features/keys';
import { notify } from '@/lib/notifications';
import { actAs, makeStudent, makeTeacher, platformOn } from '@/lib/testing';
import { setTeacherFeatures } from '@/lib/tenancy';
import { dismissNotificationAction, markNotificationsReadAction, savePreferenceAction } from './actions';
import { nextCronOccurrence } from '@/lib/jobs';
import { renderEmail } from '@/lib/email';
import { dailyDigestJob, digestSchedule } from './jobs';
import { digestEmail, groupForDigest, runDailyDigest } from './server/digest';
import { notifyUsers } from './server/deliver';
import { bellSnapshot, listInbox, restoreDismissed } from './server/inbox';
import { resolveDelivery, savePreference } from './server/preferences';

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
  await platformOn();
});
afterAll(async () => {
  await t.close();
});
beforeEach(() => actAs(null));

const FEATURES: FeatureKey[] = ['assignments', 'messaging', 'notifications', 'student_portal', 'summaries', 'recording', 'scheduling'];

function teacherNotice(teacher: { userId: string; orgId: string }, over: Partial<Parameters<typeof notifyUsers>[0]> = {}) {
  return notifyUsers({
    feature: 'assignments',
    type: 'assignments.submitted',
    orgId: teacher.orgId,
    teacherId: teacher.userId,
    audience: 'teacher',
    userIds: [teacher.userId],
    title: '3 submissions to grade: Graph basics',
    href: '/teach/grading',
    ...over,
  });
}

describe('preferences (pure)', () => {
  it('exact type beats the feature row, which beats the default', () => {
    expect(resolveDelivery([], 'assignments.graded', 'assignments')).toEqual({ inApp: true, email: true });
    expect(resolveDelivery([], 'assignments.submitted', 'assignments')).toEqual({ inApp: true, email: false });
    const rows = [
      { type: 'assignments', inApp: false, email: false },
      { type: 'assignments.graded', inApp: true, email: false },
    ];
    expect(resolveDelivery(rows, 'assignments.graded', 'assignments')).toEqual({ inApp: true, email: false });
    expect(resolveDelivery(rows, 'assignments.submitted', 'assignments')).toEqual({ inApp: false, email: false });
  });
});

describe('digest grouping (pure)', () => {
  it('groups by category, biggest first, with a one-line summary', () => {
    const d = groupForDigest([
      { type: 'messaging.new_message', feature: 'messaging', title: 'New message from Sneha' },
      { type: 'messaging.new_message', feature: 'messaging', title: 'New message from Aarav' },
      { type: 'assignments.submitted', feature: 'assignments', title: '2 submissions to grade' },
      { type: 'something.else', feature: 'summaries', title: 'Graphs II is ready' },
    ]);
    expect(d.total).toBe(4);
    expect(d.sections.map((s) => s.category)).toEqual(['messages', 'class', 'grading']);
    expect(d.summary).toBe('2 messages · 1 class update · 1 grading update');
    const email = digestEmail(d, { appUrl: 'https://debrief.test', inboxPath: '/teach/notifications' });
    expect(email.sections[0]).toMatchObject({ heading: 'Messages' });
    expect(email.intro).toBe('2 messages · 1 class update · 1 grading update.');
    const rendered = renderEmail('digest', email);
    expect(rendered.text).toContain('- New message from Sneha');
    expect(rendered.html).toContain('<h2');
  });
  it('lists at most five items per category, links them, and counts the rest', () => {
    const rows = Array.from({ length: 7 }, (_, i) => ({
      type: 'messaging.new_message',
      feature: 'messaging',
      title: `Message ${i + 1}`,
      href: `/teach/messages/c${i}`,
    }));
    const email = digestEmail(groupForDigest(rows), { appUrl: 'https://debrief.test', inboxPath: '/teach/notifications' });
    expect(email.sections[0]?.items).toHaveLength(5);
    expect(email.sections[0]?.items[0]).toEqual({ text: 'Message 1', url: 'https://debrief.test/teach/messages/c0' });
    expect(email.sections[0]?.more).toBe('and 2 more');
  });
  it('schedules the digest for 18:00 in Asia/Kolkata', () => {
    const at = nextCronOccurrence(digestSchedule.cron, new Date('2026-11-14T05:00:00Z'), digestSchedule.timeZone);
    expect(at?.toISOString()).toBe('2026-11-14T12:30:00.000Z');
    const later = nextCronOccurrence(digestSchedule.cron, new Date('2026-11-14T13:00:00Z'), digestSchedule.timeZone);
    expect(later?.toISOString()).toBe('2026-11-15T12:30:00.000Z');
    expect(digestSchedule.payload(at!)).toEqual({ day: '2026-11-14' });
  });
});

describe('delivery and inbox', () => {
  it('applies preferences: in-app only, instant email, or nothing', async () => {
    const teacher = await makeTeacher({ features: FEATURES });
    expect(await teacherNotice(teacher)).toMatchObject({ delivered: 1, emailed: 0 });
    await savePreference(teacher.userId, { type: 'assignments.submitted', inApp: true, email: true });
    expect(await teacherNotice(teacher)).toMatchObject({ delivered: 1, emailed: 1 });
    await savePreference(teacher.userId, { type: 'assignments.submitted', inApp: false, email: true });
    expect(await teacherNotice(teacher)).toMatchObject({ delivered: 0, emailed: 1 });
    await savePreference(teacher.userId, { type: 'assignments', inApp: false, email: false });
    await savePreference(teacher.userId, { type: 'assignments.submitted', inApp: false, email: false });
    expect(await teacherNotice(teacher)).toMatchObject({ delivered: 0, emailed: 0 });
    // Rows hidden in-app by preference don't show in the inbox either.
    expect((await bellSnapshot(teacher.userId)).unread).toBe(0);
  });

  it('dedupes by key until read', async () => {
    const teacher = await makeTeacher({ features: FEATURES });
    await teacherNotice(teacher, { dedupeKey: 'cnv_x' });
    expect(await teacherNotice(teacher, { dedupeKey: 'cnv_x' })).toMatchObject({ delivered: 0, skipped: 1 });
  });

  it('hides notifications of a feature that is now off, and shows them again when it is back', async () => {
    const teacher = await makeTeacher({ features: FEATURES });
    await teacherNotice(teacher);
    // A notification written without teacher/audience data (e.g. by another feature calling notify directly).
    await notify({
      feature: 'summaries',
      type: 'summaries.ready_for_review',
      orgId: teacher.orgId,
      teacherId: teacher.userId,
      audience: 'teacher',
      userIds: [teacher.userId],
      title: 'Graphs II is ready for you to review',
    });
    expect((await listInbox(teacher.userId)).items).toHaveLength(2);
    await setTeacherFeatures(teacher.userId, FEATURES.filter((f) => f !== 'assignments'));
    const inbox = await listInbox(teacher.userId);
    expect(inbox.items.map((i) => i.type)).toEqual(['summaries.ready_for_review']);
    expect(inbox.items[0]).toMatchObject({ category: 'class', actionLabel: 'Review class' });
    await platformOn(['summaries'], 'off');
    expect((await listInbox(teacher.userId)).items).toHaveLength(0);
    await platformOn(['summaries']);
    await setTeacherFeatures(teacher.userId, FEATURES);
    expect((await listInbox(teacher.userId)).items).toHaveLength(2);
  });

  it('students see a notification only while the teacher keeps the feature on', async () => {
    const teacher = await makeTeacher({ features: FEATURES });
    const s = await makeStudent({ orgId: teacher.orgId, teacherId: teacher.userId });
    await notifyUsers({
      feature: 'assignments',
      type: 'assignments.graded',
      orgId: teacher.orgId,
      teacherId: teacher.userId,
      audience: 'student',
      userIds: [s.userId],
      title: 'Your work was graded',
    });
    expect((await bellSnapshot(s.userId)).unread).toBe(1);
    await setTeacherFeatures(teacher.userId, FEATURES.filter((f) => f !== 'assignments'));
    expect((await bellSnapshot(s.userId)).unread).toBe(0);
  });

  it('mark read, mark all read and dismiss only touch the caller’s rows', async () => {
    const teacher = await makeTeacher({ features: FEATURES });
    const other = await makeTeacher({ features: FEATURES });
    await teacherNotice(teacher);
    await teacherNotice(teacher, { title: 'Second' });
    await teacherNotice(other);
    const [mine] = (await listInbox(teacher.userId)).items;
    const [theirs] = (await listInbox(other.userId)).items;
    actAs(teacher.user);
    expect(await dismissNotificationAction({ id: theirs?.id ?? '' })).toMatchObject({ ok: true, data: { dismissed: false } });
    expect(await markNotificationsReadAction({ ids: [theirs?.id ?? ''] })).toMatchObject({ ok: true, data: { marked: 0 } });
    expect(await dismissNotificationAction({ id: mine?.id ?? '' })).toMatchObject({ ok: true, data: { dismissed: true } });
    const after = await listInbox(teacher.userId);
    expect(after.items).toHaveLength(1);
    expect(after.dismissed).toBe(1);
    expect(await markNotificationsReadAction({ ids: 'all' })).toMatchObject({ ok: true, data: { marked: 1 } });
    expect((await bellSnapshot(teacher.userId)).unread).toBe(0);
    expect((await bellSnapshot(other.userId)).unread).toBe(1);
    expect(await restoreDismissed(teacher.userId)).toBe(1);
  });

  it('actions are blocked when notifications are off at the platform', async () => {
    const teacher = await makeTeacher({ features: FEATURES });
    await platformOn(['notifications'], 'off');
    actAs(teacher.user);
    expect(await savePreferenceAction({ type: 'assignments.submitted', inApp: true, email: true })).toMatchObject({
      ok: false,
      error: { code: 'FEATURE_DISABLED' },
    });
    await platformOn(['notifications']);
  });
});

describe('daily digest', () => {
  it('emails each person once with their unread, un-emailed, visible notifications', async () => {
    const teacher = await makeTeacher({ features: FEATURES });
    const quiet = await makeTeacher({ features: FEATURES });
    await teacherNotice(teacher);
    await teacherNotice(teacher, { feature: 'messaging', type: 'messaging.new_message', title: 'New message from Sneha' });
    await teacherNotice(quiet);
    actAs(quiet.user);
    const { saveDailyDigestAction } = await import('./actions');
    await saveDailyDigestAction({ dailyDigest: false });

    const before = await getDb().select().from(jobs).where(eq(jobs.name, 'platform.send_email'));
    const res = await runDailyDigest(new Date(Date.now() + 1000));
    expect(res.sent).toBeGreaterThanOrEqual(1);
    const after = await getDb().select().from(jobs).where(eq(jobs.name, 'platform.send_email'));
    const fresh = after.filter((j) => !before.some((b) => b.id === j.id));
    const toTeacher = fresh.filter((j) => JSON.stringify(j.payload).includes(teacher.user.email));
    expect(toTeacher).toHaveLength(1);
    expect(JSON.stringify(toTeacher[0]?.payload)).toContain('1 grading update · 1 message');
    expect(fresh.some((j) => JSON.stringify(j.payload).includes(quiet.user.email))).toBe(false);
    const rows = await getDb().select().from(notifications).where(eq(notifications.userId, teacher.userId));
    expect(rows.every((r) => r.emailedAt !== null)).toBe(true);
    // Running again sends nothing new for this teacher.
    const again = await runDailyDigest(new Date(Date.now() + 2000));
    expect(again.sent).toBe(0);
    expect(dailyDigestJob.feature).toBe('notifications');
  });
});
