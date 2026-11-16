import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { assignmentAudiences, assignments, chapters, classActionItems, classes, subjects, topics } from '@/db/schema';
import { getStudentContext, getTeacherContext } from '@/lib/context';
import { getDb } from '@/lib/db';
import { createTestDb, type TestDb } from '@/lib/db/test-db';
import { setEnvForTests } from '@/lib/env';
import { resetFakeRecall } from '@/lib/recall';
import { actAs, makeTeacher, platformOn } from '@/lib/testing';
import { setTeacherFeatures } from '@/lib/tenancy';
// eslint-disable-next-line no-restricted-imports -- test helpers of the recording family
import { ALL_RECORDING_FEATURES, WEBHOOK_SECRET, recordedClass, shareClass } from '@/features/recording/testing';
import { updateClassIdentityAction } from './actions';
import { studentDueItems } from './server/due';
import { getTeacherSummary } from './server/service';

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

async function syllabusFor(teacher: { userId: string; orgId: string }) {
  const db = getDb();
  const [s] = await db.insert(subjects).values({ orgId: teacher.orgId, ownerId: teacher.userId, name: 'DSA' }).returning();
  const [c] = await db.insert(chapters).values({ orgId: teacher.orgId, subjectId: s!.id, name: 'Graphs' }).returning();
  const [c2] = await db.insert(chapters).values({ orgId: teacher.orgId, subjectId: s!.id, name: 'Trees' }).returning();
  const ts = await db
    .insert(topics)
    .values([
      { orgId: teacher.orgId, subjectId: s!.id, chapterId: c!.id, name: 'BFS', position: 0 },
      { orgId: teacher.orgId, subjectId: s!.id, chapterId: c!.id, name: 'DFS', position: 1 },
    ])
    .returning();
  return { subjectId: s!.id, chapterId: c!.id, otherChapterId: c2!.id, topicIds: ts.map((x) => x.id) };
}

describe('quick review step 1: who and what was this class', () => {
  it('fills in from the class and saves subject, chapter and topics through scheduling', async () => {
    const { cls, teacher } = await recordedClass();
    const syl = await syllabusFor(teacher);
    actAs(teacher.user, { workspace: teacher.orgId });
    const before = await getTeacherSummary(await getTeacherContext(), cls.id);
    expect(before.identity).toMatchObject({ subjectId: null, chapterId: null, topicIds: [] });
    expect(before.identity.picker?.subjects.map((s) => s.name)).toEqual(['DSA']);

    const res = await updateClassIdentityAction({ classId: cls.id, subjectId: syl.subjectId, chapterId: syl.chapterId, topicIds: syl.topicIds });
    expect(res.ok).toBe(true);
    const [row] = await getDb().select().from(classes).where(eq(classes.id, cls.id));
    expect(row).toMatchObject({ subjectId: syl.subjectId, chapterId: syl.chapterId, plannedTopicIds: syl.topicIds, title: cls.title, meetingUrl: cls.meetingUrl });
    const after = await getTeacherSummary(await getTeacherContext(), cls.id);
    expect(after.syllabus.map((s) => s.name).sort()).toEqual(['BFS', 'DFS']);
  });

  it('validates topics against the chapter, refuses reviewed classes and needs syllabus', async () => {
    const { cls, teacher } = await recordedClass();
    const syl = await syllabusFor(teacher);
    actAs(teacher.user, { workspace: teacher.orgId });
    const wrong = await updateClassIdentityAction({ classId: cls.id, subjectId: syl.subjectId, chapterId: syl.otherChapterId, topicIds: syl.topicIds });
    expect(wrong.ok).toBe(false);
    if (!wrong.ok) expect(wrong.error.code).toBe('VALIDATION');

    const other = await makeTeacher({ features: ALL_RECORDING_FEATURES });
    actAs(other.user, { workspace: other.orgId });
    const foreign = await updateClassIdentityAction({ classId: cls.id, subjectId: null, chapterId: null, topicIds: [] });
    expect(foreign.ok).toBe(false);
    if (!foreign.ok) expect(foreign.error.code).toBe('NOT_FOUND');

    await setTeacherFeatures(teacher.userId, ALL_RECORDING_FEATURES.filter((f) => f !== 'syllabus'));
    actAs(teacher.user, { workspace: teacher.orgId });
    expect((await getTeacherSummary(await getTeacherContext(), cls.id)).identity.picker).toBeNull();
    const off = await updateClassIdentityAction({ classId: cls.id, subjectId: syl.subjectId, chapterId: null, topicIds: [] });
    expect(off.ok).toBe(false);
    if (!off.ok) expect(off.error.code).toBe('FEATURE_DISABLED');

    await setTeacherFeatures(teacher.userId, ALL_RECORDING_FEATURES);
    await shareClass(cls);
    const done = await updateClassIdentityAction({ classId: cls.id, subjectId: syl.subjectId, chapterId: null, topicIds: [] });
    expect(done.ok).toBe(false);
    if (!done.ok) expect(done.error.code).toBe('CONFLICT');
  });
});

describe('student due-date strip', () => {
  async function dueWorld(features = [...ALL_RECORDING_FEATURES, 'assignments' as const]) {
    const w = await recordedClass({ features });
    await shareClass(w.cls);
    const db = getDb();
    const due = new Date(Date.now() + 2 * 86_400_000);
    const [a] = await db
      .insert(assignments)
      .values({ orgId: w.teacher.orgId, teacherId: w.teacher.userId, title: 'BFS on a grid', classId: w.cls.id, dueAt: due, status: 'published', publishedAt: new Date() })
      .returning();
    await db.insert(assignmentAudiences).values({ orgId: w.teacher.orgId, assignmentId: a!.id, audienceKind: 'batch', batchId: w.batchId });
    // Another class's assignment does not show.
    await db.insert(assignments).values({ orgId: w.teacher.orgId, teacherId: w.teacher.userId, title: 'Elsewhere', dueAt: due, status: 'published' });
    await db.insert(classActionItems).values([
      { orgId: w.teacher.orgId, classId: w.cls.id, audience: 'student', text: 'Implement Dijkstra', dueAt: new Date(Date.now() + 86_400_000) },
      { orgId: w.teacher.orgId, classId: w.cls.id, audience: 'student', text: 'No date' },
      { orgId: w.teacher.orgId, classId: w.cls.id, audience: 'teacher', text: 'Teacher only', dueAt: due },
      { orgId: w.teacher.orgId, classId: w.cls.id, audience: 'student', studentId: w.sneha.studentId, text: 'Only for Sneha', dueAt: due },
    ]);
    return w;
  }

  it('lists the class’s dated work for this student, soonest first', async () => {
    const { cls, aarav } = await dueWorld();
    actAs(aarav.user);
    const items = await studentDueItems(await getStudentContext(), cls.id);
    expect(items.map((i) => [i.kind, i.title, i.done])).toEqual([
      ['todo', 'Implement Dijkstra', false],
      ['assignment', 'BFS on a grid', false],
    ]);
    expect(items[1]?.href).toMatch(/^\/learn\/assignments\/asg_/);
  });

  it('hides assignments when the teacher turns them off, and everything without the portal', async () => {
    const { cls, teacher, aarav } = await dueWorld();
    await setTeacherFeatures(teacher.userId, ALL_RECORDING_FEATURES);
    actAs(aarav.user);
    expect((await studentDueItems(await getStudentContext(), cls.id)).map((i) => i.kind)).toEqual(['todo']);
    await setTeacherFeatures(teacher.userId, ALL_RECORDING_FEATURES.filter((f) => f !== 'student_portal'));
    await expect(studentDueItems(await getStudentContext(), cls.id)).rejects.toMatchObject({ code: 'FEATURE_DISABLED' });
  });

  it('students of other workspaces get NOT_FOUND', async () => {
    const { cls } = await dueWorld();
    const other = await recordedClass();
    actAs(other.aarav.user);
    await expect(studentDueItems(await getStudentContext(), cls.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});
