import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { aiUsage, chapters, classes, subjects, topics } from '@/db/schema';
import { clearAiFixtures, getFakeAiRequests, registerAiFixture } from '@/lib/ai';
import { getDb } from '@/lib/db';
import { createTestDb, type TestDb } from '@/lib/db/test-db';
import type { FeatureKey } from '@/lib/features/keys';
import { actAs, makeTeacher, platformOn } from '@/lib/testing';
import { setTeacherFeatures } from '@/lib/tenancy';
import { draftAssignmentAction } from './actions';
import { DRAFT_ASSIGNMENT_TASK, fitRubric } from './server/draft-assignment';

const ALL: FeatureKey[] = ['content_library', 'ai_content', 'syllabus', 'difficulty', 'assignments'];

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
  await platformOn();
});
afterAll(async () => {
  await t.close();
});
afterEach(() => clearAiFixtures());

async function world(features: FeatureKey[] = ALL) {
  const teacher = await makeTeacher({ features });
  const db = getDb();
  const [s] = await db.insert(subjects).values({ orgId: teacher.orgId, ownerId: teacher.userId, name: 'DSA' }).returning();
  const [c] = await db.insert(chapters).values({ orgId: teacher.orgId, subjectId: s!.id, name: 'Graphs' }).returning();
  const [tp] = await db
    .insert(topics)
    .values({ orgId: teacher.orgId, subjectId: s!.id, chapterId: c!.id, name: 'Dijkstra' })
    .returning();
  const [cls] = await db
    .insert(classes)
    .values({
      orgId: teacher.orgId,
      teacherId: teacher.userId,
      title: 'Shortest paths',
      startsAt: new Date(Date.now() - 2 * 3600_000),
      status: 'ready',
    })
    .returning();
  return { teacher, topicId: tp!.id, classId: cls!.id };
}

const FIXTURE = {
  object: {
    title: 'Practice: Dijkstra with a heap',
    instructions: 'Tasks\n1. Run Dijkstra on the graph.\n\nSubmit\n• Your working\n\nMarking\n• Correctness 60%',
    marks: 33,
    rubric: [
      { label: 'Correctness', points: 6 },
      { label: 'Explanation', points: 3 },
      { label: ' ', points: 5 },
      { label: 'Clarity', points: 1 },
    ],
  },
};

describe('ai_content.draftAssignment', () => {
  it('drafts from topics: title, instructions, marks and a rubric that adds up', async () => {
    const { teacher, topicId } = await world();
    actAs(teacher.user);
    registerAiFixture(DRAFT_ASSIGNMENT_TASK, FIXTURE);
    const r = await draftAssignmentAction({ topicIds: [topicId], kind: 'practice', difficulty: 'hard' });
    if (!r.ok) throw new Error(r.error.message);
    expect(r.data.title).toBe('Practice: Dijkstra with a heap');
    expect(r.data.marks).toBe(33);
    expect(r.data.rubric.map((c) => c.label)).toEqual(['Correctness', 'Explanation', 'Clarity']);
    expect(r.data.rubric.reduce((s, c) => s + c.points, 0)).toBe(33);
    const req = getFakeAiRequests().find((q) => q.task === DRAFT_ASSIGNMENT_TASK);
    const prompt = JSON.stringify(req?.messages);
    expect(prompt).toContain('Dijkstra');
    expect(prompt).toContain('Level: hard');
    // Metered under the feature key.
    const usage = await getDb().select().from(aiUsage);
    expect(usage.some((u) => u.feature === 'ai_content' && u.userId === teacher.userId)).toBe(true);
  });

  it('drafts from a class and keeps the marks the teacher set', async () => {
    const { teacher, classId } = await world();
    actAs(teacher.user);
    registerAiFixture(DRAFT_ASSIGNMENT_TASK, FIXTURE);
    const r = await draftAssignmentAction({ classId, kind: 'written', marks: 20 });
    if (!r.ok) throw new Error(r.error.message);
    expect(r.data.marks).toBe(20);
    expect(r.data.rubric.reduce((s, c) => s + c.points, 0)).toBe(20);
    expect(JSON.stringify(getFakeAiRequests().at(-1)?.messages)).toContain('Shortest paths');
  });

  it('asks for a class or topics, and says when the AI wrote nothing usable', async () => {
    const { teacher, topicId } = await world();
    actAs(teacher.user);
    expect(await draftAssignmentAction({ kind: 'practice' })).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
    registerAiFixture(DRAFT_ASSIGNMENT_TASK, { object: { title: ' ', instructions: '', marks: 10, rubric: [] } });
    expect(await draftAssignmentAction({ topicIds: [topicId] })).toMatchObject({ ok: false, error: { code: 'CONFLICT' } });
  });

  it('is blocked when ai_content is off (teacher or platform)', async () => {
    const { teacher, topicId } = await world();
    await setTeacherFeatures(teacher.userId, ['content_library', 'syllabus', 'assignments']);
    actAs(teacher.user);
    expect(await draftAssignmentAction({ topicIds: [topicId] })).toMatchObject({
      ok: false,
      error: { code: 'FEATURE_DISABLED', feature: 'ai_content' },
    });
    await setTeacherFeatures(teacher.userId, ALL);
    await platformOn(['ai_content'], 'off');
    try {
      expect(await draftAssignmentAction({ topicIds: [topicId] })).toMatchObject({ ok: false, error: { code: 'FEATURE_DISABLED' } });
    } finally {
      await platformOn(['ai_content'], 'on');
    }
  });

  it('never reads another teacher’s class or topics', async () => {
    const a = await world();
    const b = await world();
    actAs(b.teacher.user);
    registerAiFixture(DRAFT_ASSIGNMENT_TASK, FIXTURE);
    expect(await draftAssignmentAction({ classId: a.classId })).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    expect(await draftAssignmentAction({ topicIds: [a.topicId] })).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
  });
});

describe('fitRubric', () => {
  it('scales points to the marks exactly, or gives up', () => {
    expect(fitRubric([{ label: 'A', points: 1 }, { label: 'B', points: 1 }], 7).reduce((s, c) => s + c.points, 0)).toBe(7);
    expect(fitRubric([{ label: 'A', points: 0 }, { label: 'B', points: Number.NaN }], 3).every((c) => c.points >= 1)).toBe(true);
    expect(fitRubric([{ label: 'A', points: 1 }, { label: 'B', points: 1 }, { label: 'C', points: 1 }], 2)).toEqual([]);
    expect(fitRubric([], 10)).toEqual([]);
  });
});
