import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { classActionItems, classBatches, classes, classSummaries, studentProgress } from '@/db/schema';
import { getTeacherContext } from '@/lib/context';
import { getDb } from '@/lib/db';
import { createTestDb, type TestDb } from '@/lib/db/test-db';
import type { FeatureKey } from '@/lib/features/keys';
import { actAs, makeStudent, makeTeacher, platformOn } from '@/lib/testing';
import { setTeacherFeatures } from '@/lib/tenancy';
import { studentActionItems } from './server/action-items';

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
  await platformOn();
});
afterAll(async () => {
  await t.close();
});
beforeEach(() => actAs(null));

const ALL: FeatureKey[] = ['scheduling', 'recording', 'summaries', 'student_insights', 'student_portal'];

/** A ready class with a published summary; to-dos for everyone, for Sneha, for Kabir and a teacher follow-up. */
async function world({ published = true } = {}) {
  const teacher = await makeTeacher({ features: ALL, name: 'Priya Sharma' });
  const s = await makeStudent({ orgId: teacher.orgId, teacherId: teacher.userId, name: 'Sneha Iyer' });
  const k = await makeStudent({ orgId: teacher.orgId, teacherId: teacher.userId, batchId: s.batchId, name: 'Kabir Singh' });
  const db = getDb();
  const [cls] = await db
    .insert(classes)
    .values({ orgId: teacher.orgId, teacherId: teacher.userId, title: 'Graphs I', status: 'ready', startsAt: new Date(Date.now() - 86_400_000) })
    .returning();
  const classId = cls!.id;
  await db.insert(classBatches).values({ classId, batchId: s.batchId, orgId: teacher.orgId });
  await db.insert(classSummaries).values({ orgId: teacher.orgId, classId, status: 'ready', tldr: 'BFS', publishedAt: published ? new Date() : null });
  const rows = await db
    .insert(classActionItems)
    .values([
      { orgId: teacher.orgId, classId, audience: 'student', text: 'Redo the BFS trace', position: 1 },
      { orgId: teacher.orgId, classId, audience: 'student', text: 'Read chapter 4', studentId: s.studentId, position: 2 },
      { orgId: teacher.orgId, classId, audience: 'student', text: 'Kabir only', studentId: k.studentId, position: 3 },
      { orgId: teacher.orgId, classId, audience: 'teacher', text: 'Prepare the quiz', position: 4 },
    ])
    .returning({ id: classActionItems.id, text: classActionItems.text });
  const id = (text: string) => rows.find((r) => r.text === text)!.id;
  actAs(teacher.user, { workspace: teacher.orgId });
  return { teacher, s, k, classId, everyone: id('Redo the BFS trace'), mine: id('Read chapter 4') };
}

describe('student profile: action items', () => {
  it("lists the student's shared to-dos with what they ticked off", async () => {
    const w = await world();
    await getDb()
      .insert(studentProgress)
      .values({ orgId: w.teacher.orgId, studentId: w.s.studentId, classId: w.classId, kind: 'todo_done', refId: w.everyone, doneAt: new Date() });
    const data = await studentActionItems(await getTeacherContext(), w.s.studentId);
    expect(data).toMatchObject({ done: 1, total: 2 });
    // Open ones first.
    expect(data!.items.map((i) => [i.text, i.done])).toEqual([
      ['Read chapter 4', false],
      ['Redo the BFS trace', true],
    ]);
    const kabir = await studentActionItems(await getTeacherContext(), w.k.studentId);
    expect(kabir!.items.map((i) => [i.text, i.done])).toEqual([
      ['Redo the BFS trace', false],
      ['Kabir only', false],
    ]);
    // A to-do for one student also counts when the teacher ticked it on the class page.
    await getDb().update(classActionItems).set({ doneAt: new Date() }).where(eq(classActionItems.id, w.mine));
    expect((await studentActionItems(await getTeacherContext(), w.s.studentId))?.done).toBe(2);
  });

  it('shows nothing until the summary is shared', async () => {
    const w = await world({ published: false });
    expect(await studentActionItems(await getTeacherContext(), w.s.studentId)).toEqual({ items: [], done: 0, total: 0 });
  });

  it('null when summaries is off; blocked without student_insights; other teachers get NOT_FOUND', async () => {
    const w = await world();
    const other = await makeTeacher({ features: ALL, name: 'Elena Brooks' });
    actAs(other.user, { workspace: other.orgId });
    await expect(studentActionItems(await getTeacherContext(), w.s.studentId)).rejects.toMatchObject({ code: 'NOT_FOUND' });

    actAs(w.teacher.user, { workspace: w.teacher.orgId });
    await setTeacherFeatures(w.teacher.userId, ['scheduling', 'student_insights', 'student_portal']);
    expect(await studentActionItems(await getTeacherContext(), w.s.studentId)).toBeNull();
    await setTeacherFeatures(w.teacher.userId, ['scheduling', 'recording', 'summaries']);
    await expect(studentActionItems(await getTeacherContext(), w.s.studentId)).rejects.toMatchObject({
      code: 'FEATURE_DISABLED',
    });
  });
});
