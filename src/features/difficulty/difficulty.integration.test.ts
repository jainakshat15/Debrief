import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getStudentContext, getTeacherContext } from '@/lib/context';
import { createTestDb, type TestDb } from '@/lib/db/test-db';
import type { FeatureKey } from '@/lib/features/keys';
import { actAs, makeStudent, makeTeacher, platformOn } from '@/lib/testing';
import { setTeacherFeatures } from '@/lib/tenancy';
import { shareItems } from '@/features/content_library/server/shares';
import { listLibrary } from '@/features/content_library/server/items';
import { listStudentContent } from '@/features/content_library/server/student';
import {
  getAttemptResult,
  getAttemptView,
  getQuizIntro,
  listStudentQuizzes,
  saveAnswer,
  startAttempt,
  submitAttempt,
} from '@/features/quizzes/server/attempts';
import { getQuizForEdit, saveQuiz } from '@/features/quizzes/server/builder';
import { getQuizResults, getStudentScoreByDifficulty, listTeacherQuizzes } from '@/features/quizzes/server/results';
import { createItem } from '@/features/content_library/server/items';

const WITH: FeatureKey[] = ['content_library', 'quizzes', 'difficulty', 'student_portal'];
const WITHOUT: FeatureKey[] = ['content_library', 'quizzes', 'student_portal'];

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
  await platformOn();
});
afterAll(async () => {
  await t.close();
});

describe('difficulty on and off', () => {
  it('shows levels when on and leaves no trace when off, keeping stored values', async () => {
    const teacher = await makeTeacher({ features: WITH });
    const student = await makeStudent({ orgId: teacher.orgId, teacherId: teacher.userId });
    actAs(teacher.user);
    let ctx = await getTeacherContext();
    const { itemId } = await saveQuiz(ctx, {
      title: 'Mix',
      status: 'ready',
      settings: { attemptsAllowed: 0 },
      questions: [
        { kind: 'true_false', prompt: 'A', options: [], correctIndexes: [0], marks: 1, difficulty: 'easy' },
        { kind: 'true_false', prompt: 'B', options: [], correctIndexes: [0], marks: 1, difficulty: 'hard' },
        { kind: 'true_false', prompt: 'C', options: [], correctIndexes: [0], marks: 1, difficulty: 'hard' },
      ],
    });
    const notes = await createItem(ctx, {
      title: 'Notes',
      status: 'ready',
      difficulty: 'hard',
      body: { type: 'notes', sections: [{ heading: 'h', body: 'b' }] },
    });
    await shareItems(ctx, { itemIds: [itemId, notes.id], batchIds: [student.batchId] });
    expect((await listTeacherQuizzes(ctx))[0]).toMatchObject({ overall: 'medium', mix: { easy: 1, medium: 0, hard: 2 } });

    actAs(student.user);
    let sctx = await getStudentContext();
    const { attemptId } = await startAttempt(sctx, itemId);
    const view = await getAttemptView(sctx, attemptId);
    for (const q of view.questions) await saveAnswer(sctx, { attemptId, questionId: q.id, selected: [0] });
    await submitAttempt(sctx, attemptId);
    expect((await getQuizIntro(sctx, itemId)).mix).toEqual({ easy: 1, medium: 0, hard: 2 });
    expect((await getAttemptResult(sctx, attemptId)).byDifficulty).toEqual({ easy: { right: 1, total: 1 }, hard: { right: 2, total: 2 } });
    expect((await listStudentContent(sctx))[0]).toMatchObject({ showDifficulty: true, difficulty: 'hard' });

    actAs(teacher.user);
    ctx = await getTeacherContext();
    expect(await getStudentScoreByDifficulty(ctx, student.studentId)).toEqual({ easy: { right: 1, total: 1 }, hard: { right: 2, total: 2 } });

    // Off: nothing exposes a level.
    await setTeacherFeatures(teacher.userId, WITHOUT);
    actAs(teacher.user);
    ctx = await getTeacherContext();
    expect((await listTeacherQuizzes(ctx))[0]).toMatchObject({ overall: null, mix: null });
    const results = await getQuizResults(ctx, itemId);
    expect(results).toMatchObject({ showDifficulty: false, mix: null, overall: null, byDifficulty: null });
    expect(results.perQuestion.every((q) => q.difficulty === null)).toBe(true);
    expect(await getStudentScoreByDifficulty(ctx, student.studentId)).toBeNull();
    // Stored values are kept for when it's turned back on.
    expect((await getQuizForEdit(ctx, itemId)).questions.map((q) => q.difficulty)).toEqual(['easy', 'hard', 'hard']);
    expect((await listLibrary(ctx)).find((r) => r.id === notes.id)?.difficulty).toBe('hard');

    actAs(student.user);
    sctx = await getStudentContext();
    const intro = await getQuizIntro(sctx, itemId);
    expect(intro).toMatchObject({ showDifficulty: false, difficulty: null, mix: null });
    expect((await listStudentQuizzes(sctx))[0]?.difficulty).toBeNull();
    const again = await startAttempt(sctx, itemId);
    expect((await getAttemptView(sctx, again.attemptId)).questions.every((q) => q.difficulty === null)).toBe(true);
    expect((await getAttemptResult(sctx, attemptId)).byDifficulty).toBeNull();
    expect((await listStudentContent(sctx))[0]?.showDifficulty).toBe(false);
  });
});
