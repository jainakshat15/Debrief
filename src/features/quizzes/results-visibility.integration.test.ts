import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { contentShares } from '@/db/schema';
import { getStudentContext, getTeacherContext } from '@/lib/context';
import { getDb } from '@/lib/db';
import { createTestDb, type TestDb } from '@/lib/db/test-db';
import type { FeatureKey } from '@/lib/features/keys';
import { shareItems } from '@/features/content_library';
import { studentMarks } from '@/features/assignments';
// eslint-disable-next-line no-restricted-imports -- review regression: the student home's marks block
import { marksSoFar } from '@/features/student_portal/server/home';
import { actAs, makeStudent, makeTeacher, platformOn } from '@/lib/testing';
import type { QuestionInput, QuizSettingsInput } from './schemas';
import { advanceQuestion, getAttemptResult, getAttemptView, startAttempt, submitAttempt } from './server/attempts';
import { saveQuiz } from './server/builder';

const ALL: FeatureKey[] = ['content_library', 'quizzes', 'assignments', 'student_portal'];
const questions: QuestionInput[] = [
  { kind: 'single', prompt: 'Which structure does BFS use?', options: ['Stack', 'Queue'], correctIndexes: [1], marks: 2 },
];

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
  await platformOn();
});
afterAll(async () => {
  await t.close();
});

async function world(settings: QuizSettingsInput, shareTo: 'one' | 'two' = 'one') {
  const teacher = await makeTeacher({ features: ALL });
  const a = await makeStudent({ orgId: teacher.orgId, teacherId: teacher.userId, name: 'A' });
  const b = await makeStudent({ orgId: teacher.orgId, teacherId: teacher.userId, name: 'B' });
  actAs(teacher.user);
  const tctx = await getTeacherContext();
  const { itemId } = await saveQuiz(tctx, { title: 'Check-in', status: 'ready', topicIds: [], settings, questions });
  const dueAt = new Date(Date.now() + 3600_000);
  await shareItems(tctx, { itemIds: [itemId], batchIds: [a.batchId], studentIds: [], dueAt });
  if (shareTo === 'two') {
    await shareItems(tctx, { itemIds: [itemId], batchIds: [b.batchId], studentIds: [], dueAt: new Date(Date.now() + 7 * 86_400_000) });
  }
  return { teacher, a, b, itemId };
}

async function take(user: { id: string; name: string; email: string }, itemId: string) {
  actAs(user);
  const sctx = await getStudentContext();
  const { attemptId } = await startAttempt(sctx, itemId);
  await submitAttempt(sctx, attemptId);
  return attemptId;
}

describe('quiz results stay hidden (review #6, #13)', () => {
  it('a quiz that never shows results keeps its grade out of "My marks" and the student home', async () => {
    const { a, itemId } = await world({ timerMode: 'none', showResults: 'never' });
    await take(a.user, itemId);
    actAs(a.user);
    const sctx = await getStudentContext();
    expect((await studentMarks(sctx)).filter((g) => g.sourceId === itemId)).toEqual([]);
    expect(await marksSoFar(sctx)).toMatchObject({ possible: 0 });
  });

  it('a quiz that shows results immediately keeps its grade visible', async () => {
    const { a, itemId } = await world({ timerMode: 'none', showResults: 'immediately' });
    await take(a.user, itemId);
    actAs(a.user);
    const sctx = await getStudentContext();
    expect((await studentMarks(sctx)).filter((g) => g.sourceId === itemId)).toHaveLength(1);
  });

  it("after_due reveals only once every batch's close date passed, not the student's own", async () => {
    const { a, itemId } = await world({ timerMode: 'none', showResults: 'after_due' }, 'two');
    const attemptId = await take(a.user, itemId);
    // Batch A's close date passes; batch B can still take the quiz.
    await getDb()
      .update(contentShares)
      .set({ dueAt: new Date(Date.now() - 60_000) })
      .where(and(eq(contentShares.contentItemId, itemId), eq(contentShares.batchId, a.batchId)));
    actAs(a.user);
    let sctx = await getStudentContext();
    expect((await getAttemptResult(sctx, attemptId)).visible).toBe(false);
    expect((await studentMarks(sctx)).filter((g) => g.sourceId === itemId)).toEqual([]);

    // Once every share is closed, results (and the grade) show.
    await getDb()
      .update(contentShares)
      .set({ dueAt: new Date(Date.now() - 30_000) })
      .where(eq(contentShares.contentItemId, itemId));
    actAs(a.user);
    sctx = await getStudentContext();
    expect((await getAttemptResult(sctx, attemptId)).visible).toBe(true);
    expect((await studentMarks(sctx)).filter((g) => g.sourceId === itemId)).toHaveLength(1);
  });
});

describe('per-question timers (review #13)', () => {
  it("sends a question's content only when the student reaches it", async () => {
    const teacher = await makeTeacher({ features: ALL });
    const a = await makeStudent({ orgId: teacher.orgId, teacherId: teacher.userId });
    actAs(teacher.user);
    const tctx = await getTeacherContext();
    const { itemId } = await saveQuiz(tctx, {
      title: 'Timed',
      status: 'ready',
      topicIds: [],
      settings: { timerMode: 'question', perQuestionSec: 30 },
      questions: [
        { kind: 'single', prompt: 'First?', options: ['x', 'y'], correctIndexes: [0], marks: 1 },
        { kind: 'single', prompt: 'Second secret?', options: ['p', 'q'], correctIndexes: [1], marks: 1, hint: 'psst' },
      ],
    });
    await shareItems(tctx, { itemIds: [itemId], batchIds: [a.batchId], studentIds: [] });
    actAs(a.user);
    const sctx = await getStudentContext();
    const { attemptId } = await startAttempt(sctx, itemId);
    const view = await getAttemptView(sctx, attemptId);
    expect(view.questions[0]).toMatchObject({ prompt: 'First?' });
    expect(view.questions[1]).toMatchObject({ prompt: '', options: [], hint: null, hidden: true });
    expect(JSON.stringify(view)).not.toContain('Second secret');

    const moved = await advanceQuestion(sctx, { attemptId, fromIndex: 0 });
    expect(moved.question).toMatchObject({ prompt: 'Second secret?', hint: 'psst' });
    expect((await getAttemptView(sctx, attemptId)).questions[1]).toMatchObject({ prompt: 'Second secret?' });
  });
});
