import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  classes,
  classInvites,
  classSummaries,
  contentItems,
  contentProgress,
  contentShares,
  notifications,
  submissions,
} from '@/db/schema';
import { getStudentContext, getTeacherContext } from '@/lib/context';
import { getDb } from '@/lib/db';
import { createTestDb, type TestDb } from '@/lib/db/test-db';
import type { FeatureKey } from '@/lib/features/keys';
import { actAs, makeStudent, makeTeacher, platformOn } from '@/lib/testing';
import { setTeacherFeatures } from '@/lib/tenancy';
import { recordSummaryRead } from '@/features/scheduling';
import { remindStudentsAction, saveAssignmentAction } from './actions';
import { classCompletion } from './server/class-progress';
import { classWorkGrid } from './server/overview';
import { sendReminders } from './server/reminders';

const FEATURES: FeatureKey[] = [
  'assignments',
  'notifications',
  'student_portal',
  'scheduling',
  'recording',
  'summaries',
  'content_library',
];
const HOUR = 3_600_000;

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
  await platformOn(FEATURES);
});
afterAll(async () => {
  await t.close();
});
beforeEach(() => actAs(null));

async function world() {
  const teacher = await makeTeacher({ features: FEATURES, name: 'Priya Sharma' });
  const s1 = await makeStudent({ orgId: teacher.orgId, teacherId: teacher.userId, name: 'Sneha Iyer' });
  const s2 = await makeStudent({ orgId: teacher.orgId, teacherId: teacher.userId, batchId: s1.batchId, name: 'Aarav Patel' });
  const [cls] = await getDb()
    .insert(classes)
    .values({ orgId: teacher.orgId, teacherId: teacher.userId, title: 'Graphs I', startsAt: new Date(Date.now() - 3 * HOUR), status: 'ready' })
    .returning();
  await getDb()
    .insert(classInvites)
    .values([s1, s2].map((s) => ({ classId: cls!.id, studentId: s.studentId, orgId: teacher.orgId })));
  actAs(teacher.user, { workspace: teacher.orgId });
  const r = await saveAssignmentAction({
    share: true,
    fields: {
      title: 'BFS practice',
      batchIds: [s1.batchId],
      dueAt: new Date(Date.now() + 48 * HOUR),
      marks: 10,
      remindBeforeHours: 0,
      classId: cls!.id,
    },
  });
  if (!r.ok) throw new Error(JSON.stringify(r.error));
  return { teacher, s1, s2, classId: cls!.id, assignmentId: r.data.id };
}

const remindersFor = async (userId: string) =>
  (await getDb().select().from(notifications).where(eq(notifications.userId, userId))).filter(
    (n) => n.type === 'assignments.reminder',
  );

describe('per-student reminders', () => {
  it('reminds one row, dedupes per student per day, and the bulk remind skips who was reminded today', async () => {
    const { teacher, s1, s2, assignmentId } = await world();
    actAs(teacher.user, { workspace: teacher.orgId });
    expect(await remindStudentsAction({ assignmentId, studentIds: [s1.studentId] })).toMatchObject({
      ok: true,
      data: { reminded: 1, owing: 1, alreadyReminded: 0 },
    });
    expect(await remindersFor(s1.userId)).toHaveLength(1);
    expect(await remindersFor(s2.userId)).toHaveLength(0);
    // Same student again today: skipped.
    expect(await remindStudentsAction({ assignmentId, studentIds: [s1.studentId] })).toMatchObject({
      ok: true,
      data: { reminded: 0, alreadyReminded: 1 },
    });
    expect(await remindersFor(s1.userId)).toHaveLength(1);
    // Bulk ("Remind N", per column): only the other student.
    expect(await remindStudentsAction({ assignmentId })).toMatchObject({ ok: true, data: { reminded: 1, owing: 2, alreadyReminded: 1 } });
    expect(await remindersFor(s2.userId)).toHaveLength(1);
    // The row marks "not started" (no openedAt), so the student's state is unchanged.
    const [row] = await getDb()
      .select()
      .from(submissions)
      .where(and(eq(submissions.assignmentId, assignmentId), eq(submissions.studentId, s1.studentId)));
    expect(row).toMatchObject({ status: 'opened', openedAt: null });
    expect(row?.remindedAt).toBeInstanceOf(Date);
    // The grid knows who was reminded today.
    const grid = await classWorkGrid(await getTeacherContext(), (await getDb().select().from(classes).where(eq(classes.teacherId, teacher.userId)))[0]!.id);
    expect(grid.cells[s1.studentId]?.[assignmentId]).toMatchObject({ state: 'assigned', remindedToday: true });
    // Tomorrow they can be reminded again.
    const tomorrow = new Date(Date.now() + 25 * HOUR);
    expect(await sendReminders(teacher.orgId, assignmentId, { now: tomorrow, studentIds: [s1.studentId], timeZone: 'Asia/Kolkata' })).toMatchObject({
      reminded: 1,
      alreadyReminded: 0,
    });
  });

  it('rejects students not given the assignment, other tenants and the feature switched off', async () => {
    const a = await world();
    const b = await world();
    actAs(a.teacher.user, { workspace: a.teacher.orgId });
    expect(await remindStudentsAction({ assignmentId: a.assignmentId, studentIds: [b.s1.studentId] })).toMatchObject({
      ok: false,
      error: { code: 'NOT_FOUND' },
    });
    expect(await remindStudentsAction({ assignmentId: b.assignmentId, studentIds: [b.s1.studentId] })).toMatchObject({
      ok: false,
      error: { code: 'NOT_FOUND' },
    });
    await setTeacherFeatures(a.teacher.userId, FEATURES.filter((f) => f !== 'assignments'));
    expect(await remindStudentsAction({ assignmentId: a.assignmentId, studentIds: [a.s1.studentId] })).toMatchObject({
      ok: false,
      error: { code: 'FEATURE_DISABLED' },
    });
  });
});

describe('class Submissions grid: summary and content completion', () => {
  async function withSummaryAndContent() {
    const w = await world();
    const db = getDb();
    await db.insert(classSummaries).values({ orgId: w.teacher.orgId, classId: w.classId, status: 'ready', publishedAt: new Date() });
    const [notes] = await db
      .insert(contentItems)
      .values({ orgId: w.teacher.orgId, ownerId: w.teacher.userId, type: 'flashcards', status: 'ready', title: 'BFS cards', classId: w.classId })
      .returning();
    await db.insert(contentShares).values({
      orgId: w.teacher.orgId,
      contentItemId: notes!.id,
      audienceKind: 'batch',
      batchId: w.s1.batchId,
      sharedById: w.teacher.userId,
      classId: w.classId,
    });
    await db.insert(contentProgress).values({ orgId: w.teacher.orgId, contentItemId: notes!.id, studentId: w.s1.studentId, status: 'done', doneAt: new Date() });
    return { ...w, itemId: notes!.id };
  }

  it('shows who read the summary and opened or finished each shared item', async () => {
    const w = await withSummaryAndContent();
    actAs(w.s2.user);
    expect(await recordSummaryRead(await getStudentContext(), { id: w.classId, orgId: w.teacher.orgId, teacherId: w.teacher.userId })).toBe(true);
    // Recorded once.
    expect(await recordSummaryRead(await getStudentContext(), { id: w.classId, orgId: w.teacher.orgId, teacherId: w.teacher.userId })).toBe(false);

    actAs(w.teacher.user, { workspace: w.teacher.orgId });
    const c = await classCompletion(await getTeacherContext(), w.classId);
    const summaryCol = c.columns.find((x) => x.kind === 'summary');
    expect(c.columns.map((x) => x.kind)).toEqual(['summary', 'content']);
    expect(c.cells[w.s2.studentId]?.[summaryCol!.id]).toBe('done');
    expect(c.cells[w.s1.studentId]?.[summaryCol!.id]).toBe('not_started');
    expect(c.cells[w.s1.studentId]?.[w.itemId]).toBe('done');
    expect(c.cells[w.s2.studentId]?.[w.itemId]).toBe('not_started');
    expect(c.students.map((s) => s.name)).toEqual(['Aarav Patel', 'Sneha Iyer']);
  });

  it('hides each column when its feature is off, and shows nothing for another teacher’s class', async () => {
    const w = await withSummaryAndContent();
    await setTeacherFeatures(w.teacher.userId, FEATURES.filter((f) => f !== 'content_library'));
    actAs(w.teacher.user, { workspace: w.teacher.orgId });
    expect((await classCompletion(await getTeacherContext(), w.classId)).columns.map((x) => x.kind)).toEqual(['summary']);
    await setTeacherFeatures(w.teacher.userId, ['assignments', 'content_library', 'scheduling']);
    expect((await classCompletion(await getTeacherContext(), w.classId)).columns.map((x) => x.kind)).toEqual(['content']);
    await setTeacherFeatures(w.teacher.userId, ['assignments', 'scheduling']);
    expect((await classCompletion(await getTeacherContext(), w.classId)).columns).toEqual([]);

    const other = await world();
    actAs(other.teacher.user, { workspace: other.teacher.orgId });
    expect((await classCompletion(await getTeacherContext(), w.classId)).columns).toEqual([]);
    // A student whose teacher turned summaries off records nothing.
    actAs(w.s1.user);
    expect(await recordSummaryRead(await getStudentContext(), { id: w.classId, orgId: w.teacher.orgId, teacherId: w.teacher.userId })).toBe(false);
  });
});
