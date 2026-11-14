import { and, eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { chapters, grades, jobs, quizAttempts, subjects, topics } from '@/db/schema';
import { getStudentContext, getTeacherContext } from '@/lib/context';
import { getDb } from '@/lib/db';
import { createTestDb, type TestDb } from '@/lib/db/test-db';
import { isAppError } from '@/lib/errors';
import type { FeatureKey } from '@/lib/features/keys';
import { listLibrary, loadStudentItems, shareItems } from '@/features/content_library';
import { actAs, makeStudent, makeTeacher, platformOn } from '@/lib/testing';
import { setTeacherFeatures } from '@/lib/tenancy';
import { saveQuizAction, startAttemptAction, submitAttemptAction } from './actions';
import type { QuestionInput, QuizSettingsInput } from './schemas';
import {
  advanceQuestion,
  autoSubmitIfExpired,
  getAttemptResult,
  getAttemptView,
  getQuizIntro,
  saveAnswer,
  startAttempt,
  submitAttempt,
} from './server/attempts';
import { getQuizForEdit, saveQuiz } from './server/builder';
import { countUngradedQuizAnswers, gradeQuizAnswer, listUngradedQuizAnswers } from './server/grading';
import { closeQuiz, getQuizResults, getStudentScoreByDifficulty } from './server/results';

const ALL: FeatureKey[] = ['content_library', 'quizzes', 'difficulty', 'ai_content', 'student_portal'];

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
  await platformOn();
});
afterAll(async () => {
  await t.close();
});
afterEach(() => {
  vi.useRealTimers();
});

const allKinds: QuestionInput[] = [
  { kind: 'single', prompt: 'Which structure does BFS use?', options: ['Stack', 'Queue', 'Heap'], correctIndexes: [1], marks: 1, difficulty: 'easy', explanation: 'BFS visits level by level.' },
  { kind: 'multi', prompt: 'Which run in O(V+E)?', options: ['BFS', 'DFS', 'Dijkstra (heap)'], correctIndexes: [0, 1], marks: 2, difficulty: 'medium' },
  { kind: 'true_false', prompt: 'Dijkstra handles negative edges.', options: ['True', 'False'], correctIndexes: [1], marks: 1, difficulty: 'easy' },
  { kind: 'short', prompt: 'What set stops BFS revisiting nodes?', acceptedAnswers: ['visited', 'visited set'], marks: 1, difficulty: 'medium' },
  { kind: 'numeric', prompt: 'Edges in a tree with 10 nodes?', numericAnswer: 9, tolerance: 0, marks: 1, difficulty: 'hard' },
  { kind: 'long', prompt: 'Explain why Dijkstra fails with negative edges.', marks: 5, difficulty: 'hard', explanation: 'A settled node could get cheaper later.' },
];

async function world(options: { features?: FeatureKey[]; settings?: QuizSettingsInput; questions?: QuestionInput[] } = {}) {
  const teacher = await makeTeacher({ features: options.features ?? ALL });
  const student = await makeStudent({ orgId: teacher.orgId, teacherId: teacher.userId, name: 'Sneha Iyer' });
  actAs(teacher.user);
  const tctx = await getTeacherContext();
  const { itemId } = await saveQuiz(tctx, {
    title: 'Graphs check-in',
    status: 'ready',
    topicIds: [],
    settings: options.settings ?? { timerMode: 'none' },
    questions: options.questions ?? allKinds,
  });
  await shareItems(tctx, { itemIds: [itemId], batchIds: [student.batchId], studentIds: [] });
  return { teacher, student, itemId, tctx };
}

async function asStudent(user: { id: string; name: string; email: string }) {
  actAs(user);
  return getStudentContext();
}

function code(e: unknown) {
  return isAppError(e) ? e.code : String(e);
}

describe('quiz flow', () => {
  it('grades every question type, queues long answers and records the best score', async () => {
    const { teacher, student, itemId } = await world();
    const sctx = await asStudent(student.user);
    const intro = await getQuizIntro(sctx, itemId);
    expect(intro).toMatchObject({ questionCount: 6, totalMarks: 11, canStart: true, difficulty: 'medium' });

    const { attemptId } = await startAttempt(sctx, itemId);
    const view = await getAttemptView(sctx, attemptId);
    expect(view.questions).toHaveLength(6);
    // The answer key never reaches the taking screen.
    expect(JSON.stringify(view)).not.toContain('correctIndexes');
    expect(JSON.stringify(view)).not.toContain('acceptedAnswers');

    const byPrompt = (s: string) => view.questions.find((q) => q.prompt.startsWith(s))!;
    await saveAnswer(sctx, { attemptId, questionId: byPrompt('Which structure').id, selected: [1] });
    await saveAnswer(sctx, { attemptId, questionId: byPrompt('Which run').id, selected: [0, 1] });
    await saveAnswer(sctx, { attemptId, questionId: byPrompt('Dijkstra handles').id, selected: [0] });
    await saveAnswer(sctx, { attemptId, questionId: byPrompt('What set').id, text: ' Visited ' });
    await saveAnswer(sctx, { attemptId, questionId: byPrompt('Edges').id, text: '9' });
    await saveAnswer(sctx, { attemptId, questionId: byPrompt('Explain').id, text: 'Because settled nodes…' });
    // Re-answering replaces the earlier answer.
    await saveAnswer(sctx, { attemptId, questionId: byPrompt('Which structure').id, selected: [1] });

    await submitAttempt(sctx, attemptId);
    const result = await getAttemptResult(sctx, attemptId);
    expect(result).toMatchObject({ visible: true, score: 5, maxScore: 11, correctCount: 4, needsGrading: true });
    expect(result.review.find((r) => r.kind === 'true_false')).toMatchObject({ correct: false });
    expect(result.review.find((r) => r.kind === 'long')).toMatchObject({ pending: true });
    expect(result.byDifficulty).toEqual({ easy: { right: 1, total: 2 }, medium: { right: 2, total: 2 }, hard: { right: 1, total: 1 } });

    actAs(teacher.user);
    const tctx = await getTeacherContext();
    expect(await countUngradedQuizAnswers(tctx)).toBe(1);
    const [pending] = await listUngradedQuizAnswers(tctx);
    expect(pending).toMatchObject({ studentName: 'Sneha Iyer', marks: 5, answerText: 'Because settled nodes…' });
    await expect(gradeQuizAnswer(tctx, { attemptId, questionId: pending!.questionId, earned: 6 })).rejects.toMatchObject({
      code: 'VALIDATION',
    });
    await gradeQuizAnswer(tctx, { attemptId, questionId: pending!.questionId, earned: 4, feedback: 'Good' });
    expect(await countUngradedQuizAnswers(tctx)).toBe(0);
    const [grade] = await getDb()
      .select()
      .from(grades)
      .where(and(eq(grades.sourceId, itemId), eq(grades.studentId, student.studentId)));
    expect(grade).toMatchObject({ source: 'quiz', score: 9, maxScore: 11 });

    const results = await getQuizResults(tctx, itemId);
    expect(results).toMatchObject({ submitted: 1, audience: 1, averagePercent: 82, needsGrading: 0 });
    expect(results.perQuestion.find((p) => p.kind === 'true_false')?.percent).toBe(0);
    expect(results.distribution.at(-1)?.count).toBe(1);
    const scores = await getStudentScoreByDifficulty(tctx, student.studentId);
    expect(scores?.hard).toEqual({ right: 2, total: 2 });

    // One attempt allowed by default.
    const again = await asStudent(student.user);
    await expect(startAttempt(again, itemId)).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('resumes the same attempt with the same server deadline after a refresh', async () => {
    const { student, itemId } = await world({ settings: { timerMode: 'quiz', quizMinutes: 1, shuffleQuestions: true, shuffleOptions: true } });
    const sctx = await asStudent(student.user);
    const first = await startAttempt(sctx, itemId);
    const second = await startAttempt(sctx, itemId);
    expect(second).toEqual({ attemptId: first.attemptId, resumed: true });
    const a = await getAttemptView(sctx, first.attemptId);
    const b = await getAttemptView(sctx, first.attemptId);
    expect(b.deadlineAt).toBe(a.deadlineAt);
    expect(b.questions.map((q) => q.id)).toEqual(a.questions.map((q) => q.id));
    expect(b.questions.map((q) => q.options.map((o) => o.index))).toEqual(a.questions.map((q) => q.options.map((o) => o.index)));
    expect(new Date(a.deadlineAt!).getTime() - new Date(a.startedAt).getTime()).toBe(60_000);
    // An auto-submit job is queued for the deadline.
    const queued = await getDb().select().from(jobs).where(eq(jobs.dedupeKey, `quizzes.auto_submit:${first.attemptId}`));
    expect(queued).toHaveLength(1);
  });

  it('rejects answers and submits after time-out, and auto-submits', async () => {
    const { student, itemId } = await world({ settings: { timerMode: 'quiz', quizMinutes: 1, attemptsAllowed: 3 } });
    const sctx = await asStudent(student.user);
    const start = new Date();
    vi.useFakeTimers({ toFake: ['Date'], now: start });
    const { attemptId } = await startAttempt(sctx, itemId);
    const view = await getAttemptView(sctx, attemptId);
    const q0 = view.questions[0]!;
    vi.setSystemTime(start.getTime() + 30_000);
    await saveAnswer(sctx, { attemptId, questionId: q0.id, selected: [1] });
    vi.setSystemTime(start.getTime() + 64_000); // inside the 5 s grace
    await saveAnswer(sctx, { attemptId, questionId: q0.id, selected: [1] });
    vi.setSystemTime(start.getTime() + 70_000);
    const late = await saveAnswer(sctx, { attemptId, questionId: q0.id, selected: [0] }).catch((e: unknown) => e);
    expect(code(late)).toBe('CONFLICT');
    const [row] = await getDb().select().from(quizAttempts).where(eq(quizAttempts.id, attemptId));
    expect(row).toMatchObject({ status: 'auto_submitted', score: 1, usedSec: 60 });

    // A second attempt left open past its deadline: late submit is refused, the job closes it.
    const next = await startAttempt(sctx, itemId);
    vi.setSystemTime(start.getTime() + 70_000 + 120_000);
    expect(code(await submitAttempt(sctx, next.attemptId).catch((e: unknown) => e))).toBe('CONFLICT');
    const third = await startAttempt(sctx, itemId);
    vi.setSystemTime(start.getTime() + 70_000 + 120_000 + 30_000);
    expect(await autoSubmitIfExpired(third.attemptId)).toBe('skipped');
    vi.setSystemTime(start.getTime() + 70_000 + 120_000 + 90_000);
    expect(await autoSubmitIfExpired(third.attemptId)).toBe('submitted');
    expect(await autoSubmitIfExpired(third.attemptId)).toBe('skipped');
  });

  it('per-question timers lock past questions and move on by themselves', async () => {
    const { student, itemId } = await world({
      settings: { timerMode: 'question', perQuestionSec: 10 },
      questions: [allKinds[0]!, allKinds[2]!, allKinds[3]!],
    });
    const sctx = await asStudent(student.user);
    const start = new Date();
    vi.useFakeTimers({ toFake: ['Date'], now: start });
    const { attemptId } = await startAttempt(sctx, itemId);
    const view = await getAttemptView(sctx, attemptId);
    expect(view.position).toMatchObject({ index: 0 });
    const [q0, q1, q2] = view.questions;
    await saveAnswer(sctx, { attemptId, questionId: q0!.id, selected: [1] });
    // Going ahead early.
    expect(await advanceQuestion(sctx, { attemptId, fromIndex: 0 })).toMatchObject({ index: 1, finished: false });
    expect(code(await saveAnswer(sctx, { attemptId, questionId: q0!.id, selected: [0] }).catch((e: unknown) => e))).toBe('CONFLICT');
    // Q2's 10 s run out while the tab is closed; the refresh lands on Q3.
    vi.setSystemTime(start.getTime() + 15_000);
    const after = await getAttemptView(sctx, attemptId);
    expect(after.position?.index).toBe(2);
    expect(code(await saveAnswer(sctx, { attemptId, questionId: q1!.id, selected: [1] }).catch((e: unknown) => e))).toBe('CONFLICT');
    await saveAnswer(sctx, { attemptId, questionId: q2!.id, text: 'visited' });
    vi.setSystemTime(start.getTime() + 60_000);
    const done = await getAttemptView(sctx, attemptId);
    expect(done.status).toBe('auto_submitted');
    const result = await getAttemptResult(sctx, attemptId);
    expect(result).toMatchObject({ score: 2, correctCount: 2 });
  });

  it('closing a quiz submits open attempts and blocks new ones', async () => {
    const { student, itemId, teacher } = await world({ settings: { attemptsAllowed: 0, showResults: 'after_due' } });
    let sctx = await asStudent(student.user);
    const { attemptId } = await startAttempt(sctx, itemId);
    actAs(teacher.user);
    expect(await closeQuiz(await getTeacherContext(), itemId)).toEqual({ submitted: 1 });
    sctx = await asStudent(student.user);
    expect(code(await startAttempt(sctx, itemId).catch((e: unknown) => e))).toBe('CONFLICT');
    // Results show once the quiz is closed.
    expect((await getAttemptResult(sctx, attemptId)).visible).toBe(true);
  });

  it('hides results until the close date when the teacher asks', async () => {
    const { student, itemId } = await world({ settings: { showResults: 'never' } });
    const sctx = await asStudent(student.user);
    const { attemptId } = await startAttempt(sctx, itemId);
    await submitAttempt(sctx, attemptId);
    const r = await getAttemptResult(sctx, attemptId);
    expect(r).toMatchObject({ visible: false, score: null, review: [] });
  });
});

describe('sections, topic names and library score', () => {
  it('saves question sections, shows topic names on the intro and averages best scores in the library', async () => {
    const teacher = await makeTeacher({ features: ALL });
    const student = await makeStudent({ orgId: teacher.orgId, teacherId: teacher.userId, name: 'Arjun Rao' });
    const db = getDb();
    const [subject] = await db
      .insert(subjects)
      .values({ orgId: teacher.orgId, ownerId: teacher.userId, name: 'Algorithms' })
      .returning();
    const [chapter] = await db
      .insert(chapters)
      .values({ orgId: teacher.orgId, subjectId: subject!.id, name: 'Graphs' })
      .returning();
    const [bfs, dfs] = await db
      .insert(topics)
      .values([
        { orgId: teacher.orgId, subjectId: subject!.id, chapterId: chapter!.id, name: 'BFS', position: 0 },
        { orgId: teacher.orgId, subjectId: subject!.id, chapterId: chapter!.id, name: 'DFS', position: 1 },
      ])
      .returning();
    actAs(teacher.user);
    const tctx = await getTeacherContext();
    const { itemId } = await saveQuiz(tctx, {
      title: 'Traversals',
      status: 'ready',
      topicIds: [],
      settings: { timerMode: 'none', attemptsAllowed: 2 },
      questions: [
        { kind: 'true_false', prompt: 'BFS uses a queue.', options: ['True', 'False'], correctIndexes: [0], marks: 1, topicId: dfs!.id, section: 'Part A' },
        { kind: 'true_false', prompt: 'DFS uses a queue.', options: ['True', 'False'], correctIndexes: [1], marks: 1, topicId: bfs!.id, section: '  ' },
      ],
    });
    const forEdit = await getQuizForEdit(tctx, itemId);
    expect(forEdit.questions.map((q) => q.section)).toEqual(['Part A', null]);
    await shareItems(tctx, { itemIds: [itemId], batchIds: [student.batchId], studentIds: [] });

    // No item topics: the intro lists the questions' topics by name, in question order.
    const sctx = await asStudent(student.user);
    const intro = await getQuizIntro(sctx, itemId);
    expect(intro.topicNames).toEqual(['DFS', 'BFS']);
    expect(JSON.stringify(intro.topicNames)).not.toContain('top_');

    const { attemptId } = await startAttempt(sctx, itemId);
    const view = await getAttemptView(sctx, attemptId);
    expect(view.questions.find((q) => q.prompt.startsWith('BFS'))?.section).toBe('Part A');
    for (const q of view.questions) await saveAnswer(sctx, { attemptId, questionId: q.id, selected: [0] });
    await submitAttempt(sctx, attemptId); // 1 of 2 → 50%
    const second = await startAttempt(await asStudent(student.user), itemId);
    const view2 = await getAttemptView(sctx, second.attemptId);
    for (const q of view2.questions)
      await saveAnswer(sctx, { attemptId: second.attemptId, questionId: q.id, selected: q.prompt.startsWith('BFS') ? [0] : [1] });
    await submitAttempt(sctx, second.attemptId); // best 100%

    actAs(teacher.user);
    const lib = await listLibrary(await getTeacherContext());
    expect(lib.find((r) => r.id === itemId)?.averagePercent).toBe(100);
  });
});

describe('builder validation', () => {
  it('requires complete questions to save as ready, but not as a draft', async () => {
    const teacher = await makeTeacher({ features: ALL });
    actAs(teacher.user);
    const bad = await saveQuizAction({
      title: 'Bad',
      status: 'ready',
      settings: {},
      questions: [{ kind: 'single', prompt: 'Q', options: ['a', ''], correctIndexes: [0], marks: 1 }],
    });
    expect(bad).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
    if (!bad.ok) expect(bad.error.fieldErrors?.['questions.0']).toEqual(['Add at least two options.']);
    const draft = await saveQuizAction({
      title: '',
      status: 'draft',
      settings: {},
      questions: [{ kind: 'single', prompt: '', options: [], correctIndexes: [], marks: 1 }],
    });
    expect(draft.ok).toBe(true);
    if (draft.ok) {
      const edit = await getQuizForEdit(await getTeacherContext(), draft.data.itemId);
      expect(edit).toMatchObject({ title: 'Untitled quiz', status: 'draft' });
      // Saving again keeps question ids.
      const id = edit.questions[0]!.id;
      await saveQuiz(await getTeacherContext(), {
        itemId: draft.data.itemId,
        title: 'Fixed',
        status: 'ready',
        settings: {},
        questions: [{ ...edit.questions[0]!, prompt: 'Q?', options: ['a', 'b'], correctIndexes: [0] }],
      });
      const again = await getQuizForEdit(await getTeacherContext(), draft.data.itemId);
      expect(again.questions[0]!.id).toBe(id);
    }
  });
});

describe('gating and tenancy', () => {
  it('blocks quizzes when the teacher has content library but not quizzes', async () => {
    const { teacher, student, itemId } = await world();
    await setTeacherFeatures(teacher.userId, ['content_library', 'difficulty', 'student_portal']);
    actAs(teacher.user);
    const r = await saveQuizAction({ title: 'x', status: 'draft', settings: {}, questions: [] });
    expect(r).toMatchObject({ ok: false, error: { code: 'FEATURE_DISABLED', feature: 'quizzes' } });
    const lib = await listLibrary(await getTeacherContext());
    expect(lib.some((row) => row.type === 'quiz')).toBe(false);
    // Students no longer see the quiz anywhere, and can't start it.
    const sctx = await asStudent(student.user);
    expect(await loadStudentItems(sctx, {})).toHaveLength(0);
    expect(code(await startAttempt(sctx, itemId).catch((e: unknown) => e))).toBe('NOT_FOUND');
    const action = await startAttemptAction({ itemId });
    expect(action.ok).toBe(false);
  });

  it('blocks everything when the platform switch is off', async () => {
    const { teacher, student, itemId } = await world();
    await platformOn(['quizzes'], 'off');
    try {
      actAs(teacher.user);
      expect(await saveQuizAction({ title: 'x', status: 'draft', settings: {}, questions: [] })).toMatchObject({
        ok: false,
        error: { code: 'FEATURE_DISABLED' },
      });
      actAs(student.user);
      expect(await startAttemptAction({ itemId })).toMatchObject({ ok: false, error: { code: 'FEATURE_DISABLED' } });
    } finally {
      await platformOn(['quizzes'], 'on');
    }
  });

  it('denies other workspaces', async () => {
    const { itemId, student } = await world();
    const other = await makeTeacher({ features: ALL });
    const outsider = await makeStudent({ orgId: other.orgId, teacherId: other.userId });
    actAs(other.user);
    const octx = await getTeacherContext();
    expect(code(await getQuizForEdit(octx, itemId).catch((e: unknown) => e))).toBe('NOT_FOUND');
    expect(
      await saveQuizAction({ itemId, title: 'Hijack', status: 'draft', settings: {}, questions: [] }),
    ).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    expect(code(await getQuizResults(octx, itemId).catch((e: unknown) => e))).toBe('NOT_FOUND');
    actAs(outsider.user);
    expect(await startAttemptAction({ itemId })).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    // Someone else's attempt is not found either.
    const sctx = await asStudent(student.user);
    const { attemptId } = await startAttempt(sctx, itemId);
    actAs(outsider.user);
    expect(await submitAttemptAction({ attemptId })).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
  });
});
