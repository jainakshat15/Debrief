import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { classes, contentItems, jobs } from '@/db/schema';
import { createJobRegistry, drainJobs, enqueue } from '@/lib/jobs';
import { clearAiFixtures, getFakeAiRequests, registerAiFixture } from '@/lib/ai';
import { getTeacherContext } from '@/lib/context';
import { getDb } from '@/lib/db';
import { createTestDb, type TestDb } from '@/lib/db/test-db';
import type { FeatureKey } from '@/lib/features/keys';
import { actAs, makeTeacher, platformOn } from '@/lib/testing';
import { setTeacherFeatures } from '@/lib/tenancy';
import { loadQuiz } from '@/features/quizzes';
import { draftQuestionsAction, refineAction, retryGenerationAction, startGenerationAction } from './actions';
import { generateFromClassJob, generateJob } from './jobs';
import type { AiQuestion } from './schemas';
import { distribute, sanitizeQuestion, sanitizeQuestions } from './lib/sanitize';
import { runGeneration, SKIPPED_AI_OFF, SKIPPED_QUIZZES_OFF } from './server/generate';

const ALL: FeatureKey[] = ['content_library', 'ai_content', 'quizzes', 'difficulty'];
const TEXT = 'Breadth-first search explores a graph level by level using a queue and a visited set to avoid repeats.';

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
  await platformOn();
});
afterAll(async () => {
  await t.close();
});
afterEach(() => clearAiFixtures());

const aq = (over: Partial<AiQuestion>): AiQuestion => ({
  kind: 'single',
  prompt: 'Which structure does BFS use?',
  options: ['Stack', 'Queue', 'Heap', 'Tree'],
  correctIndexes: [1],
  acceptedAnswers: [],
  numericAnswer: null,
  tolerance: null,
  explanation: 'Level by level.',
  difficulty: null,
  topic: null,
  ...over,
});

describe('sanitize (repair of AI questions)', () => {
  it('repairs what it can and drops the rest', () => {
    const topics = [{ id: 'top_1', name: 'BFS and the visited set' }];
    expect(sanitizeQuestion(aq({ correctIndexes: [9] }), topics)).toBeNull();
    expect(sanitizeQuestion(aq({ prompt: '  ' }), topics)).toBeNull();
    expect(sanitizeQuestion(aq({ options: ['A', 'a', ''] }), topics)).toBeNull();
    expect(sanitizeQuestion(aq({ correctIndexes: [1, 2] }), topics)).toMatchObject({ kind: 'multi', correctIndexes: [1, 2] });
    expect(sanitizeQuestion(aq({ options: ['Queue', 'queue', 'Stack'], correctIndexes: [1] }), topics)).toMatchObject({
      options: ['Queue', 'Stack'],
      correctIndexes: [0],
    });
    expect(sanitizeQuestion(aq({ kind: 'true_false', options: ['False', 'True'], correctIndexes: [1] }), topics)).toMatchObject({
      options: ['True', 'False'],
      correctIndexes: [0],
    });
    expect(sanitizeQuestion(aq({ kind: 'short', acceptedAnswers: [' ', ''] }), topics)).toBeNull();
    expect(sanitizeQuestion(aq({ kind: 'numeric', numericAnswer: 9, tolerance: -0.5 }), topics)).toMatchObject({ numericAnswer: 9, tolerance: 0.5 });
    expect(sanitizeQuestion(aq({ kind: 'long' }), topics)).toMatchObject({ kind: 'long', marks: 5 });
    expect(sanitizeQuestion(aq({ topic: 'bfs and the visited set' }), topics)?.topicId).toBe('top_1');
  });

  it('applies the requested difficulty or a mixed spread, and none when difficulty is off', () => {
    const raw = Array.from({ length: 10 }, (_, i) => aq({ prompt: `Q${i}` }));
    const mixed = sanitizeQuestions(raw, { count: 10, difficulty: 'mixed', difficultyOn: true, topics: [] });
    expect(mixed.questions.map((q) => q.difficulty)).toEqual(['easy', 'easy', 'easy', 'medium', 'medium', 'medium', 'medium', 'hard', 'hard', 'hard']);
    const hard = sanitizeQuestions(raw, { count: 3, difficulty: 'hard', difficultyOn: true, topics: [] });
    expect(hard.questions.map((q) => q.difficulty)).toEqual(['hard', 'hard', 'hard']);
    expect(hard.dropped).toBe(7);
    const off = sanitizeQuestions(raw, { count: 2, difficulty: 'hard', difficultyOn: false, topics: [] });
    expect(off.questions.every((q) => q.difficulty === null)).toBe(true);
  });

  it('distributes counts by topic weight', () => {
    expect(distribute(10, ['a', 'b'], { a: 60, b: 40 })).toEqual([{ id: 'a', n: 6 }, { id: 'b', n: 4 }]);
    expect(distribute(5, ['a', 'b', 'c'], undefined).reduce((s, x) => s + x.n, 0)).toBe(5);
  });
});

describe('generation', () => {
  it('writes a quiz draft through the job, repairing an invalid first answer', async () => {
    const teacher = await makeTeacher({ features: ALL });
    actAs(teacher.user);
    registerAiFixture('ai_content.generate_quiz', [
      { text: '{"title": "BFS", "questions": "not a list"}' },
      { object: { title: 'BFS basics', questions: [aq({}), aq({ kind: 'true_false', prompt: 'BFS uses a stack.', options: ['True', 'False'], correctIndexes: [1] }), aq({ correctIndexes: [7] })] } },
    ]);
    const r = await startGenerationAction({ type: 'quiz', source: 'text', text: TEXT, count: 5, difficulty: 'easy', questionKinds: ['single', 'true_false'] });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const [queued] = await getDb().select().from(jobs).where(eq(jobs.name, 'ai_content.generate'));
    expect(queued).toBeDefined();
    let [item] = await getDb().select().from(contentItems).where(eq(contentItems.id, r.data.itemId));
    expect(item).toMatchObject({ status: 'draft', source: 'ai', type: 'quiz' });
    expect(item?.generation?.state).toBe('queued');

    expect(await runGeneration(r.data.itemId)).toBe('done');
    [item] = await getDb().select().from(contentItems).where(eq(contentItems.id, r.data.itemId));
    expect(item).toMatchObject({ title: 'BFS basics', status: 'draft', difficulty: 'easy' });
    expect(item?.generation).toMatchObject({ state: 'done', progress: 100, repaired: true });
    const { questions } = await loadQuiz(teacher.orgId, r.data.itemId);
    expect(questions.map((q) => [q.kind, q.difficulty])).toEqual([
      ['single', 'easy'],
      ['true_false', 'easy'],
    ]);
    // Metered under the feature key.
    expect(getFakeAiRequests().every((req) => req.task.startsWith('ai_content.'))).toBe(true);
  });

  it('records a failure the teacher can retry when the AI output is unusable', async () => {
    const teacher = await makeTeacher({ features: ALL });
    actAs(teacher.user);
    registerAiFixture('ai_content.generate_flashcards', { object: { title: 'x', cards: [{ front: ' ', back: '', topic: null }] } });
    const r = await startGenerationAction({ type: 'flashcards', source: 'text', text: TEXT, count: 4 });
    if (!r.ok) throw new Error(r.error.message);
    expect(await runGeneration(r.data.itemId)).toBe('failed');
    const [item] = await getDb().select().from(contentItems).where(eq(contentItems.id, r.data.itemId));
    expect(item?.generation).toMatchObject({ state: 'failed' });
    expect(item?.generation?.error).toMatch(/didn’t write anything/);
  });

  it('writes notes and refines them', async () => {
    const teacher = await makeTeacher({ features: ALL });
    actAs(teacher.user);
    registerAiFixture('ai_content.generate_notes', { object: { title: 'BFS notes', sections: [{ heading: 'Queue', body: 'Use a queue.' }] } });
    const r = await startGenerationAction({ type: 'notes', source: 'text', text: TEXT, count: 2, difficulty: 'medium' });
    if (!r.ok) throw new Error(r.error.message);
    await runGeneration(r.data.itemId);
    registerAiFixture('ai_content.refine', { object: { title: 'x', sections: [{ heading: 'Queue', body: 'A simpler explanation.' }] } });
    const refined = await refineAction({ itemId: r.data.itemId, instruction: 'easier' });
    expect(refined.ok).toBe(true);
    const [item] = await getDb().select().from(contentItems).where(eq(contentItems.id, r.data.itemId));
    expect(item?.body).toEqual({ type: 'notes', sections: [{ heading: 'Queue', body: 'A simpler explanation.' }] });
    expect(item?.difficulty).toBe('easy');
    expect(item?.generation?.history).toHaveLength(1);
    expect(await refineAction({ itemId: r.data.itemId, instruction: 'custom', prompt: '' })).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
  });

  it('drafts builder questions without saving them', async () => {
    const teacher = await makeTeacher({ features: ['content_library', 'ai_content', 'quizzes'] });
    actAs(teacher.user);
    registerAiFixture('ai_content.draft_questions', { object: { questions: [aq({ difficulty: 'hard' })] } });
    // No topic and no class → asks for a topic.
    expect(await draftQuestionsAction({ count: 2, kinds: ['single'] })).toMatchObject({ ok: false, error: { code: 'CONFLICT' } });
  });
});

describe('gating', () => {
  it('blocks generation when ai_content is off, and quizzes when quizzes is off', async () => {
    const teacher = await makeTeacher({ features: ['content_library', 'ai_content'] });
    actAs(teacher.user);
    expect(await startGenerationAction({ type: 'quiz', source: 'text', text: TEXT, count: 3 })).toMatchObject({
      ok: false,
      error: { code: 'FEATURE_DISABLED', feature: 'quizzes' },
    });
    await setTeacherFeatures(teacher.userId, ['content_library']);
    expect(await startGenerationAction({ type: 'notes', source: 'text', text: TEXT, count: 3 })).toMatchObject({
      ok: false,
      error: { code: 'FEATURE_DISABLED', feature: 'ai_content' },
    });
    await platformOn(['ai_content'], 'off');
    try {
      await setTeacherFeatures(teacher.userId, ['content_library', 'ai_content']);
      expect(await startGenerationAction({ type: 'notes', source: 'text', text: TEXT, count: 3 })).toMatchObject({
        ok: false,
        error: { code: 'FEATURE_DISABLED' },
      });
    } finally {
      await platformOn(['ai_content'], 'on');
    }
  });

  it('marks a queued draft skipped (not stuck "queued") when ai_content is turned off before the job runs', async () => {
    // The runner would skip a feature job without calling the handler, so the job checks the feature itself.
    expect(generateJob.feature).toBeNull();
    const teacher = await makeTeacher({ features: ALL });
    actAs(teacher.user);
    const r = await startGenerationAction({ type: 'notes', source: 'text', text: TEXT, count: 2 });
    if (!r.ok) throw new Error(r.error.message);
    await setTeacherFeatures(teacher.userId, ['content_library', 'quizzes']);
    expect(await runGeneration(r.data.itemId)).toBe('skipped');
    let [item] = await getDb().select().from(contentItems).where(eq(contentItems.id, r.data.itemId));
    expect(item?.generation).toMatchObject({ state: 'skipped', error: SKIPPED_AI_OFF });
    expect(item?.body).toBeNull();
    expect(getFakeAiRequests().some((req) => req.task === 'ai_content.generate_notes')).toBe(false);
    // A second delivery of the same job leaves it alone.
    expect(await runGeneration(r.data.itemId)).toBe('skipped');

    // Back on: "Try again" queues it and the job writes it.
    await setTeacherFeatures(teacher.userId, ALL);
    expect(await retryGenerationAction({ itemId: r.data.itemId })).toMatchObject({ ok: true });
    [item] = await getDb().select().from(contentItems).where(eq(contentItems.id, r.data.itemId));
    expect(item?.generation?.state).toBe('queued');
    registerAiFixture('ai_content.generate_notes', { object: { title: 'BFS', sections: [{ heading: 'Queue', body: 'Use a queue.' }] } });
    expect(await runGeneration(r.data.itemId)).toBe('done');
  });

  it('marks a queued quiz skipped when quizzes are turned off before the job runs', async () => {
    const teacher = await makeTeacher({ features: ALL });
    actAs(teacher.user);
    const r = await startGenerationAction({ type: 'quiz', source: 'text', text: TEXT, count: 3 });
    if (!r.ok) throw new Error(r.error.message);
    await setTeacherFeatures(teacher.userId, ['content_library', 'ai_content']);
    expect(await runGeneration(r.data.itemId)).toBe('skipped');
    const [item] = await getDb().select().from(contentItems).where(eq(contentItems.id, r.data.itemId));
    expect(item?.generation).toMatchObject({ state: 'skipped', error: SKIPPED_QUIZZES_OFF });
  });

  it('marks a queued draft skipped when the platform turns ai_content off', async () => {
    const teacher = await makeTeacher({ features: ALL });
    actAs(teacher.user);
    const r = await startGenerationAction({ type: 'notes', source: 'text', text: TEXT, count: 2 });
    if (!r.ok) throw new Error(r.error.message);
    await platformOn(['ai_content'], 'off');
    try {
      expect(await runGeneration(r.data.itemId)).toBe('skipped');
    } finally {
      await platformOn(['ai_content'], 'on');
    }
    const [item] = await getDb().select().from(contentItems).where(eq(contentItems.id, r.data.itemId));
    expect(item?.generation?.state).toBe('skipped');
  });

  it('denies refining another workspace’s item', async () => {
    const owner = await makeTeacher({ features: ALL });
    actAs(owner.user);
    registerAiFixture('ai_content.generate_notes', { object: { title: 'N', sections: [{ heading: 'H', body: 'B' }] } });
    const r = await startGenerationAction({ type: 'notes', source: 'text', text: TEXT, count: 1 });
    if (!r.ok) throw new Error(r.error.message);
    const other = await makeTeacher({ features: ALL });
    actAs(other.user);
    await getTeacherContext();
    expect(await refineAction({ itemId: r.data.itemId, instruction: 'shorter' })).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
  });
});

describe('content to create now (from the class quick review)', () => {
  async function classFor(teacherId: string, orgId: string) {
    const [cls] = await getDb()
      .insert(classes)
      .values({ orgId, teacherId, title: 'Graphs I: BFS', startsAt: new Date(Date.now() - 2 * 3600_000), status: 'ready' })
      .returning({ id: classes.id });
    return cls!.id;
  }
  const draftsFor = async (classId: string) =>
    getDb().select({ type: contentItems.type }).from(contentItems).where(eq(contentItems.classId, classId));

  it('creates one AI draft per chosen type, as the class teacher', async () => {
    const teacher = await makeTeacher({ features: ALL });
    const classId = await classFor(teacher.userId, teacher.orgId);
    await enqueue(
      'ai_content.generate-from-class',
      { classId, types: ['quiz', 'flashcards', 'unknown'], difficulty: 'hard' },
      { orgId: teacher.orgId, teacherId: teacher.userId },
    );
    expect(await drainJobs(createJobRegistry([generateFromClassJob]))).toMatchObject({ succeeded: 1 });
    expect((await draftsFor(classId)).map((d) => d.type).sort()).toEqual(['flashcards', 'quiz']);
  });

  it('skips quiz drafts when quizzes is off, and the whole job when ai_content is off', async () => {
    const teacher = await makeTeacher({ features: ['content_library', 'ai_content'] });
    const classId = await classFor(teacher.userId, teacher.orgId);
    await enqueue('ai_content.generate-from-class', { classId, types: ['quiz', 'notes'] }, { orgId: teacher.orgId, teacherId: teacher.userId });
    await drainJobs(createJobRegistry([generateFromClassJob]));
    expect((await draftsFor(classId)).map((d) => d.type)).toEqual(['notes']);

    await setTeacherFeatures(teacher.userId, ['content_library']);
    const other = await classFor(teacher.userId, teacher.orgId);
    await enqueue('ai_content.generate-from-class', { classId: other, types: ['notes'] }, { orgId: teacher.orgId, teacherId: teacher.userId });
    expect(await drainJobs(createJobRegistry([generateFromClassJob]))).toMatchObject({ skipped: 1 });
    expect(await draftsFor(other)).toHaveLength(0);
  });
});
