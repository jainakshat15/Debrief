import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  assignmentAudiences,
  assignments,
  classBatches,
  classes,
  classSummaries,
  enrollments,
  grades,
  jobs,
  notifications,
} from '@/db/schema';
import { getStudentContext } from '@/lib/context';
import { getDb } from '@/lib/db';
import { createTestDb, type TestDb } from '@/lib/db/test-db';
import type { FeatureKey } from '@/lib/features/keys';
import { getContributions } from '@/features/registry';
import { actAs, makeStudent, makeTeacher, platformOn } from '@/lib/testing';
import { setTeacherFeatures, upsertRosterStudent } from '@/lib/tenancy';
import { leaveBatchAction } from './actions';
import { deliverToStudents } from './server/deliver';
import { dueWork, latestSummaries, marksSoFar, myBatches, portalOwners, upcomingClasses } from './server/home';

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
  await platformOn();
});
afterAll(async () => {
  await t.close();
});
beforeEach(() => actAs(null));

const ALL: FeatureKey[] = [
  'scheduling',
  'recording',
  'summaries',
  'assignments',
  'quizzes',
  'content_library',
  'messaging',
  'notifications',
  'student_portal',
];

async function world(features: FeatureKey[] = ALL) {
  const teacher = await makeTeacher({ features, name: 'Priya Sharma' });
  const s = await makeStudent({ orgId: teacher.orgId, teacherId: teacher.userId, name: 'Sneha Iyer' });
  const db = getDb();
  const now = Date.now();
  const [upcoming] = await db
    .insert(classes)
    .values({ orgId: teacher.orgId, teacherId: teacher.userId, title: 'Graphs II', startsAt: new Date(now + 86_400_000), meetingUrl: 'https://meet.google.com/abc-defg-hij' })
    .returning();
  const [done] = await db
    .insert(classes)
    .values({ orgId: teacher.orgId, teacherId: teacher.userId, title: 'Graphs I', status: 'ready', reviewedAt: new Date(), startsAt: new Date(now - 86_400_000) })
    .returning();
  for (const c of [upcoming, done]) {
    await db.insert(classBatches).values({ classId: c?.id as string, batchId: s.batchId, orgId: teacher.orgId });
  }
  await db.insert(classSummaries).values({ orgId: teacher.orgId, classId: done?.id as string, status: 'ready', tldr: 'BFS and the visited set', generatedAt: new Date() });
  const [asg] = await db
    .insert(assignments)
    .values({ orgId: teacher.orgId, teacherId: teacher.userId, title: 'Graph traversal practice', status: 'published', dueAt: new Date(now + 2 * 86_400_000) })
    .returning();
  await db.insert(assignmentAudiences).values({ orgId: teacher.orgId, assignmentId: asg?.id as string, audienceKind: 'batch', batchId: s.batchId });
  await db.insert(grades).values({
    orgId: teacher.orgId,
    studentId: s.studentId,
    teacherId: teacher.userId,
    source: 'assignment',
    sourceId: 'smb_x',
    title: 'Trees worksheet',
    score: 8,
    maxScore: 10,
    gradedAt: new Date(),
  });
  actAs(s.user);
  return { teacher, s, ctx: await getStudentContext() };
}

describe('student home blocks', () => {
  it('show the student’s classes, due work, summaries, marks and batches', async () => {
    const { ctx } = await world();
    expect((await upcomingClasses(ctx)).map((c) => [c.title, c.upcoming])).toEqual([['Graphs II', true], ['Graphs I', false]]);
    expect((await dueWork(ctx)).map((d) => d.title)).toEqual(['Graph traversal practice']);
    expect((await latestSummaries(ctx)).map((x) => x.tldr)).toEqual(['BFS and the visited set']);
    expect(await marksSoFar(ctx)).toMatchObject({ earned: 8, possible: 10 });
    const batches = await myBatches(ctx);
    expect(batches[0]).toMatchObject({ teachers: ['Priya Sharma'], emailOnly: false });
  });

  it('each block is empty when its feature is off for the teacher', async () => {
    const { teacher, s, ctx } = await world(['scheduling', 'student_portal', 'messaging']);
    expect(await upcomingClasses(ctx)).toHaveLength(2);
    expect(await dueWork(ctx)).toHaveLength(0);
    expect(await latestSummaries(ctx)).toHaveLength(0);
    expect(await marksSoFar(ctx)).toBeNull();
    // The registry only offers widgets of features the student's teachers have on.
    const ids = getContributions(ctx.features, 'studentHomeWidgets').map((w) => w.id);
    expect(ids).toContain('student_portal.overview');
    expect(ids).toContain('messaging.unread-messages');
    expect(ids).not.toContain('assignments.work-due');
    await setTeacherFeatures(teacher.userId, ['scheduling']);
    actAs(s.user);
    const off = await getStudentContext();
    expect(off.portal).toBe(false);
    expect(await upcomingClasses(off)).toHaveLength(0);
    expect(await portalOwners(off, 'scheduling')).toHaveLength(0);
    expect((await myBatches(off))[0]?.emailOnly).toBe(true);
  });

  it('never shows another workspace’s items', async () => {
    const a = await world();
    const b = await world();
    expect((await upcomingClasses(a.ctx)).length).toBe(2);
    actAs(b.s.user);
    const bctx = await getStudentContext();
    const titles = (await dueWork(bctx)).map((d) => d.id);
    const aIds = (await dueWork(a.ctx)).map((d) => d.id);
    expect(titles.some((id) => aIds.includes(id))).toBe(false);
  });
});

describe('leave batch', () => {
  it('removes the enrollment; blocked when the portal is off at the platform', async () => {
    const { s } = await world();
    actAs(s.user);
    await platformOn(['student_portal'], 'off');
    expect(await leaveBatchAction({ batchId: s.batchId })).toMatchObject({ ok: false, error: { code: 'FEATURE_DISABLED' } });
    await platformOn(['student_portal']);
    actAs(s.user);
    expect(await leaveBatchAction({ batchId: s.batchId })).toMatchObject({ ok: true });
    const [e] = await getDb().select().from(enrollments).where(eq(enrollments.studentId, s.studentId));
    expect(e?.status).toBe('removed');
  });
});

describe('deliverToStudents', () => {
  it('portal on: in-app for accounts, email for roster-only students', async () => {
    const { teacher, s } = await world();
    const { studentId: rosterOnly } = await upsertRosterStudent({ orgId: teacher.orgId, name: 'Rohan Gupta', email: 'rohan@student.example' });
    const r = await deliverToStudents({
      feature: 'summaries',
      type: 'summaries.shared',
      orgId: teacher.orgId,
      teacherId: teacher.userId,
      studentIds: [s.studentId, rosterOnly],
      title: 'Graphs I summary is ready',
      href: '/learn/classes/x',
      emailBody: 'BFS and the visited set.',
    });
    expect(r).toMatchObject({ mode: 'portal', inApp: 1 });
    expect(r.emailed).toBeGreaterThanOrEqual(1);
    const mails = await getDb().select().from(jobs).where(eq(jobs.name, 'platform.send_email'));
    expect(mails.some((m) => JSON.stringify(m.payload).includes('rohan@student.example'))).toBe(true);
  });

  it('portal off: everyone gets an email with the content, nothing in-app', async () => {
    const { teacher, s } = await world(['summaries', 'recording', 'scheduling', 'notifications']);
    const r = await deliverToStudents({
      feature: 'summaries',
      type: 'summaries.shared',
      orgId: teacher.orgId,
      teacherId: teacher.userId,
      studentIds: [s.studentId],
      title: 'Graphs I summary',
      emailBody: 'Unique summary text 4821',
    });
    expect(r).toEqual({ mode: 'email_only', inApp: 0, emailed: 1 });
    const inApp = await getDb().select().from(notifications).where(eq(notifications.userId, s.userId));
    expect(inApp).toHaveLength(0);
    const mails = await getDb().select().from(jobs).where(eq(jobs.name, 'platform.send_email'));
    expect(mails.some((m) => JSON.stringify(m.payload).includes('Unique summary text 4821'))).toBe(true);
  });

  it('suppressed when the emitting feature is off', async () => {
    const { teacher, s } = await world(['student_portal', 'notifications']);
    const r = await deliverToStudents({
      feature: 'summaries',
      type: 'summaries.shared',
      orgId: teacher.orgId,
      teacherId: teacher.userId,
      studentIds: [s.studentId],
      title: 'x',
    });
    expect(r.mode).toBe('suppressed');
  });
});
