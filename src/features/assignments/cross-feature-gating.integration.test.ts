import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { assignments, chapters, classTopics, classes, quizQuestions, subjects, topics } from '@/db/schema';
import { getStudentContext, getTeacherContext } from '@/lib/context';
import { getDb } from '@/lib/db';
import { createTestDb, type TestDb } from '@/lib/db/test-db';
import type { FeatureKey } from '@/lib/features/keys';
import { actAs, makeStudent, makeTeacher, platformOn } from '@/lib/testing';
import { setTeacherFeatures } from '@/lib/tenancy';
import { loadSyllabusTree } from '@/features/content_library';
import { loadQuiz } from '@/features/quizzes';
// eslint-disable-next-line no-restricted-imports -- review regression: quiz builder vs. difficulty off
import { saveQuiz } from '@/features/quizzes/server/builder';
// eslint-disable-next-line no-restricted-imports -- review regression: AI source material scoping
import { classMaterial, topicMaterial } from '@/features/ai_content/server/source';
import { saveAssignmentAction } from './actions';
import { listStudentWork } from './server/student';
import { getAssignmentDetail, listAssignments } from './server/teacher';

const ALL: FeatureKey[] = [
  'assignments',
  'student_portal',
  'syllabus',
  'difficulty',
  'content_library',
  'quizzes',
  'ai_content',
  'scheduling',
  'recording',
  'summaries',
];

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
  await platformOn();
});
afterAll(async () => {
  await t.close();
});
beforeEach(() => actAs(null));

async function syllabusOf(teacher: { userId: string; orgId: string }) {
  const db = getDb();
  const [subject] = await db.insert(subjects).values({ orgId: teacher.orgId, ownerId: teacher.userId, name: 'Algorithms' }).returning();
  const [chapter] = await db.insert(chapters).values({ orgId: teacher.orgId, subjectId: subject!.id, name: 'Graphs' }).returning();
  const [topic] = await db
    .insert(topics)
    .values({ orgId: teacher.orgId, subjectId: subject!.id, chapterId: chapter!.id, name: 'Breadth-first search', position: 0 })
    .returning();
  return { subjectId: subject!.id, chapterId: chapter!.id, topicId: topic!.id };
}

describe('cross-feature data is hidden when its feature is off (review #12)', () => {
  it('assignments: no difficulty or syllabus topics for the teacher or students once those are off', async () => {
    const teacher = await makeTeacher({ features: ALL });
    const s = await makeStudent({ orgId: teacher.orgId, teacherId: teacher.userId });
    const syl = await syllabusOf(teacher);
    actAs(teacher.user, { workspace: teacher.orgId });
    const saved = await saveAssignmentAction({
      share: true,
      fields: {
        title: 'BFS homework',
        batchIds: [s.batchId],
        marks: 10,
        dueAt: new Date(Date.now() + 86_400_000),
        difficulty: 'hard',
        subjectId: syl.subjectId,
        chapterId: syl.chapterId,
        topicIds: [syl.topicId],
      },
    });
    if (!saved.ok) throw new Error(JSON.stringify(saved.error));
    const [row] = await getDb().select().from(assignments).where(eq(assignments.id, saved.data.id));
    expect(row).toMatchObject({ difficulty: 'hard', topicIds: [syl.topicId] });

    await setTeacherFeatures(teacher.userId, ['assignments', 'student_portal', 'content_library']);
    actAs(teacher.user, { workspace: teacher.orgId });
    const ctx = await getTeacherContext();
    const [listed] = await listAssignments(ctx);
    expect(listed?.assignment).toMatchObject({ difficulty: null, topicIds: [] });
    expect((await getAssignmentDetail(ctx, saved.data.id)).assignment).toMatchObject({ difficulty: null, topicIds: [] });
    expect(await loadSyllabusTree(ctx)).toEqual({ subjects: [] });

    actAs(s.user);
    const [work] = await listStudentWork(await getStudentContext());
    expect(work?.assignment).toMatchObject({ difficulty: null, topicIds: [] });
  });

  it("quizzes: the builder can't set difficulty while it is off (existing levels are kept)", async () => {
    const teacher = await makeTeacher({ features: ['content_library', 'quizzes', 'difficulty'] });
    actAs(teacher.user, { workspace: teacher.orgId });
    const { itemId } = await saveQuiz(await getTeacherContext(), {
      title: 'Levels',
      status: 'ready',
      topicIds: [],
      settings: { timerMode: 'none' },
      questions: [{ kind: 'true_false', prompt: 'Q1', options: ['True', 'False'], correctIndexes: [0], marks: 1, difficulty: 'easy' }],
    });
    await setTeacherFeatures(teacher.userId, ['content_library', 'quizzes']);
    actAs(teacher.user, { workspace: teacher.orgId });
    const { questions } = await loadQuiz(teacher.orgId, itemId);
    await saveQuiz(await getTeacherContext(), {
      itemId,
      title: 'Levels',
      status: 'ready',
      topicIds: [],
      settings: { timerMode: 'none' },
      questions: [
        { id: questions[0]!.id, kind: 'true_false', prompt: 'Q1', options: ['True', 'False'], correctIndexes: [0], marks: 1, difficulty: 'hard' },
        { kind: 'true_false', prompt: 'Q2', options: ['True', 'False'], correctIndexes: [1], marks: 1, difficulty: 'hard' },
      ],
    });
    const rows = await getDb().select().from(quizQuestions).orderBy(quizQuestions.position);
    const mine = rows.filter((r) => r.orgId === teacher.orgId);
    expect(mine.map((r) => r.difficulty)).toEqual(['easy', null]);
  });

  it("ai_content: topic material uses only the teacher's own classes, and summaries/transcripts only when those are on (#11)", async () => {
    const teacher = await makeTeacher({ features: ALL });
    const other = await makeTeacher({ features: ALL });
    const { addMember } = await import('@/lib/tenancy');
    await addMember(teacher.orgId, other.userId, 'teacher');
    const syl = await syllabusOf(teacher);
    const db = getDb();
    const [mine] = await db
      .insert(classes)
      .values({ orgId: teacher.orgId, teacherId: teacher.userId, title: 'Mine', startsAt: new Date(), durationMin: 60, timeZone: 'Asia/Kolkata' })
      .returning();
    const [theirs] = await db
      .insert(classes)
      .values({ orgId: teacher.orgId, teacherId: other.userId, title: 'Theirs', startsAt: new Date(), durationMin: 60, timeZone: 'Asia/Kolkata' })
      .returning();
    await db.insert(classTopics).values([
      { orgId: teacher.orgId, classId: mine!.id, title: 'BFS', topicId: syl.topicId, summary: 'MY NOTES on BFS', position: 0 },
      { orgId: teacher.orgId, classId: theirs!.id, title: 'BFS', topicId: syl.topicId, summary: 'OTHER TEACHER private notes', position: 0 },
    ]);
    const m = await topicMaterial(teacher.orgId, teacher.userId, [syl.topicId], undefined);
    expect(m.text).toContain('MY NOTES');
    expect(m.text).not.toContain('OTHER TEACHER');

    await setTeacherFeatures(teacher.userId, ['content_library', 'ai_content', 'syllabus', 'scheduling']);
    const without = await topicMaterial(teacher.orgId, teacher.userId, [syl.topicId], undefined);
    expect(without.text).not.toContain('MY NOTES');
    const cls = await classMaterial(teacher.orgId, teacher.userId, mine!.id);
    expect(cls.text).not.toContain('MY NOTES');

    await setTeacherFeatures(teacher.userId, ['content_library', 'ai_content']);
    await expect(topicMaterial(teacher.orgId, teacher.userId, [syl.topicId], undefined)).rejects.toMatchObject({
      code: 'FEATURE_DISABLED',
    });
  });
});
