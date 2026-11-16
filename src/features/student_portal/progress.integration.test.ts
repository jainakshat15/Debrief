import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  assignmentAudiences,
  assignments,
  classActionItems,
  classBatches,
  classes,
  classSummaries,
} from '@/db/schema';
import { getStudentContext } from '@/lib/context';
import { getDb } from '@/lib/db';
import { createTestDb, type TestDb } from '@/lib/db/test-db';
import type { FeatureKey } from '@/lib/features/keys';
import { actAs, makeStudent, makeTeacher, platformOn } from '@/lib/testing';
import { setTeacherFeatures } from '@/lib/tenancy';
import { markSummaryReadAction, setTodoDoneAction } from './actions';
import { classProgress } from './server/class-progress';
import { dueWork } from './server/home';
import { studentTodos } from './server/todos';

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
  await platformOn();
});
afterAll(async () => {
  await t.close();
});
beforeEach(() => actAs(null));

const DAY = 86_400_000;
const ALL: FeatureKey[] = [
  'scheduling',
  'recording',
  'summaries',
  'assignments',
  'content_library',
  'student_portal',
];

/**
 * A ready class with a published summary for Sneha's batch, an assignment set from it, and to-dos: one for everyone
 * (due in two days), one for Sneha, one for Kabir (same batch) and a teacher follow-up.
 */
async function world(features: FeatureKey[] = ALL, { published = true } = {}) {
  const teacher = await makeTeacher({ features, name: 'Priya Sharma' });
  const s = await makeStudent({ orgId: teacher.orgId, teacherId: teacher.userId, name: 'Sneha Iyer' });
  const k = await makeStudent({ orgId: teacher.orgId, teacherId: teacher.userId, batchId: s.batchId, name: 'Kabir Singh' });
  const db = getDb();
  const [cls] = await db
    .insert(classes)
    .values({
      orgId: teacher.orgId,
      teacherId: teacher.userId,
      title: 'Graphs I',
      status: 'ready',
      reviewedAt: new Date(),
      startsAt: new Date(Date.now() - DAY),
    })
    .returning();
  const classId = cls!.id;
  await db.insert(classBatches).values({ classId, batchId: s.batchId, orgId: teacher.orgId });
  await db.insert(classSummaries).values({
    orgId: teacher.orgId,
    classId,
    status: 'ready',
    tldr: 'BFS and the visited set',
    generatedAt: new Date(),
    publishedAt: published ? new Date() : null,
  });
  const [asg] = await db
    .insert(assignments)
    .values({ orgId: teacher.orgId, teacherId: teacher.userId, classId, title: 'Graph practice', status: 'published', dueAt: new Date(Date.now() + 3 * DAY) })
    .returning();
  await db.insert(assignmentAudiences).values({ orgId: teacher.orgId, assignmentId: asg!.id, audienceKind: 'batch', batchId: s.batchId });
  const item = (text: string, extra: Partial<typeof classActionItems.$inferInsert> = {}) => ({
    orgId: teacher.orgId,
    classId,
    audience: 'student' as const,
    text,
    ...extra,
  });
  const rows = await db
    .insert(classActionItems)
    .values([
      item('Redo the BFS trace', { dueAt: new Date(Date.now() + 2 * DAY), position: 1 }),
      item('Read chapter 4', { studentId: s.studentId, position: 2 }),
      item('Kabir only', { studentId: k.studentId, position: 3 }),
      item('Prepare the quiz', { audience: 'teacher', position: 4 }),
    ])
    .returning({ id: classActionItems.id, text: classActionItems.text });
  const id = (text: string) => rows.find((r) => r.text === text)!.id;
  actAs(s.user);
  return { teacher, s, k, classId, everyone: id('Redo the BFS trace'), mine: id('Read chapter 4'), kabirs: id('Kabir only'), followUp: id('Prepare the quiz') };
}

const studentCtx = async (user: { id: string; name: string; email: string }) => {
  actAs(user);
  return getStudentContext();
};

describe('student to-dos and class progress', () => {
  it('lists only the to-dos for everyone or for this student, once the summary is shared', async () => {
    const w = await world();
    const todos = await studentTodos(await studentCtx(w.s.user));
    expect(todos.map((x) => x.text)).toEqual(['Redo the BFS trace', 'Read chapter 4']);
    expect(todos.every((x) => !x.done)).toBe(true);

    const draft = await world(ALL, { published: false });
    expect(await studentTodos(await studentCtx(draft.s.user))).toEqual([]);
    expect(await setTodoDoneAction({ id: draft.everyone, done: true })).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
  });

  it('ticks to-dos off, puts dated to-dos in "Due next" and counts n of m done in the class', async () => {
    const w = await world();
    let ctx = await studentCtx(w.s.user);
    const due = await dueWork(ctx);
    expect(due.filter((d) => d.kind === 'todo').map((d) => d.title)).toEqual(['Redo the BFS trace']);
    expect(due.find((d) => d.kind === 'todo')).toMatchObject({ classTitle: 'Graphs I', teacherName: 'Priya Sharma', overdue: false });

    let p = await classProgress(ctx, w.classId, w.teacher.orgId, w.teacher.userId);
    // assignment + summary + two to-dos
    expect(p).toMatchObject({ done: 0, total: 4 });
    expect(p?.summary?.read).toBe(false);

    expect(await setTodoDoneAction({ id: w.everyone, done: true })).toMatchObject({ ok: true, data: { done: true } });
    expect(await markSummaryReadAction({ classId: w.classId })).toMatchObject({ ok: true });
    // Idempotent.
    expect(await markSummaryReadAction({ classId: w.classId })).toMatchObject({ ok: true });
    ctx = await studentCtx(w.s.user);
    expect((await dueWork(ctx)).filter((d) => d.kind === 'todo')).toEqual([]);
    p = await classProgress(ctx, w.classId, w.teacher.orgId, w.teacher.userId);
    expect(p).toMatchObject({ done: 2, total: 4 });

    // Untick.
    expect(await setTodoDoneAction({ id: w.everyone, done: false })).toMatchObject({ ok: true });
    ctx = await studentCtx(w.s.user);
    expect((await classProgress(ctx, w.classId, w.teacher.orgId, w.teacher.userId))?.done).toBe(1);

    // Ticks are per student: Kabir still has the shared to-do open.
    const kctx = await studentCtx(w.k.user);
    expect((await studentTodos(kctx)).map((x) => [x.text, x.done])).toEqual([
      ['Redo the BFS trace', false],
      ['Kabir only', false],
    ]);
  });

  it("can't tick another student's to-do, a teacher follow-up or another workspace's to-do", async () => {
    const w = await world();
    await studentCtx(w.s.user);
    expect(await setTodoDoneAction({ id: w.kabirs, done: true })).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    expect(await setTodoDoneAction({ id: w.followUp, done: true })).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    const other = await world();
    await studentCtx(w.s.user);
    expect(await setTodoDoneAction({ id: other.everyone, done: true })).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    expect(await markSummaryReadAction({ classId: other.classId })).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
  });

  it('summaries off: no to-dos, no summary item, nothing in "Due next"; portal off: no progress at all', async () => {
    const w = await world();
    await setTeacherFeatures(w.teacher.userId, ALL.filter((k) => k !== 'summaries' && k !== 'recording'));
    let ctx = await studentCtx(w.s.user);
    expect(await studentTodos(ctx)).toEqual([]);
    expect((await dueWork(ctx)).some((d) => d.kind === 'todo')).toBe(false);
    const p = await classProgress(ctx, w.classId, w.teacher.orgId, w.teacher.userId);
    expect(p).toMatchObject({ total: 1, summary: null, todos: [] });
    expect(await setTodoDoneAction({ id: w.everyone, done: true })).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });

    await setTeacherFeatures(w.teacher.userId, ALL.filter((k) => k !== 'student_portal'));
    ctx = await studentCtx(w.s.user);
    expect(await classProgress(ctx, w.classId, w.teacher.orgId, w.teacher.userId)).toBeNull();
    expect(await studentTodos(ctx)).toEqual([]);
    expect(await setTodoDoneAction({ id: w.everyone, done: true })).toMatchObject({ ok: false, error: { code: 'FEATURE_DISABLED' } });
  });

  it('the Action items section turned off hides the to-dos', async () => {
    const w = await world();
    const { eq } = await import('drizzle-orm');
    await getDb().update(classes).set({ sections: { todos: false } }).where(eq(classes.id, w.classId));
    const ctx = await studentCtx(w.s.user);
    expect(await studentTodos(ctx)).toEqual([]);
    expect((await classProgress(ctx, w.classId, w.teacher.orgId, w.teacher.userId))?.total).toBe(2);
  });
});
