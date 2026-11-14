import 'server-only';
import { and, asc, desc, eq, inArray, ne } from 'drizzle-orm';
import { contentItems, contentShares, quizAttempts, quizzes, students, topics } from '@/db/schema';
import type { TeacherContext } from '@/lib/context';
import { getDb, withTransaction } from '@/lib/db';
import { notFound } from '@/lib/errors';
import { isEnabled, requireFeature } from '@/lib/features';
import { track } from '@/lib/usage';
import {
  addToScores,
  hasScores,
  levelOf,
  mergeScores,
  mixOf,
  overallLevel,
  type ScoresByDifficulty,
} from '@/features/difficulty/lib';
import { getOwnedItem, resolveAudience } from '@/features/content_library';
import { isAnswered, percentOf } from '../lib/grading';
import { timeLabel } from '../lib/timer';
import { loadQuiz, settingsOf } from './builder';
import { finalizeAttempt } from './attempts';

export interface QuizResults {
  itemId: string;
  title: string;
  status: string;
  closedAt: Date | null;
  timeLabel: string;
  questionCount: number;
  totalMarks: number;
  passMarkPct: number | null;
  showDifficulty: boolean;
  mix: { easy: number; medium: number; hard: number; none: number } | null;
  overall: 'easy' | 'medium' | 'hard' | null;
  audience: number;
  submitted: number;
  inProgress: number;
  needsGrading: number;
  averagePercent: number | null;
  passRate: number | null;
  /** Students' best percent bucketed: 0–19, 20–39, 40–59, 60–79, 80–100. */
  distribution: { label: string; count: number }[];
  perQuestion: {
    id: string;
    position: number;
    prompt: string;
    kind: string;
    difficulty: 'easy' | 'medium' | 'hard' | null;
    topicName: string | null;
    answered: number;
    correct: number;
    percent: number | null;
  }[];
  perTopic: { topicId: string; name: string; correct: number; total: number; percent: number }[];
  byDifficulty: ScoresByDifficulty | null;
  students: {
    studentId: string;
    name: string;
    attempts: number;
    bestPercent: number | null;
    lastAttemptId: string | null;
    lastStatus: string | null;
    submittedAt: Date | null;
    needsGrading: boolean;
    usedSec: number | null;
  }[];
}

/** Results for the teacher: distribution, per-question correctness, per-topic and per-student. */
export async function getQuizResults(ctx: TeacherContext, itemId: string): Promise<QuizResults> {
  requireFeature(ctx, 'quizzes');
  const db = getDb();
  const item = await getOwnedItem(ctx, itemId, db);
  if (item.type !== 'quiz') throw notFound('Quiz');
  const { quiz, questions } = await loadQuiz(ctx.orgId, item.id, db);
  const showDifficulty = isEnabled(ctx, 'difficulty');

  const activeShares = await db
    .select({ audienceKind: contentShares.audienceKind, batchId: contentShares.batchId, studentId: contentShares.studentId, revokedAt: contentShares.revokedAt })
    .from(contentShares)
    .where(and(eq(contentShares.orgId, ctx.orgId), eq(contentShares.contentItemId, item.id)));
  const audienceIds = await resolveAudience(
    ctx.orgId,
    activeShares.filter((s) => !s.revokedAt),
    db,
  );

  const attempts = await db
    .select()
    .from(quizAttempts)
    .where(and(eq(quizAttempts.orgId, ctx.orgId), eq(quizAttempts.quizId, quiz.id)))
    .orderBy(asc(quizAttempts.attemptNo));
  const studentIds = [...new Set([...audienceIds, ...attempts.map((a) => a.studentId)])];
  const people = studentIds.length
    ? await db
        .select({ id: students.id, name: students.name })
        .from(students)
        .where(and(eq(students.orgId, ctx.orgId), inArray(students.id, studentIds)))
    : [];
  const topicIds = [...new Set(questions.flatMap((q) => (q.topicId ? [q.topicId] : [])))];
  const topicRows = topicIds.length
    ? await db
        .select({ id: topics.id, name: topics.name })
        .from(topics)
        .where(and(eq(topics.orgId, ctx.orgId), inArray(topics.id, topicIds)))
    : [];
  const topicName = new Map(topicRows.map((t) => [t.id, t.name]));

  const finished = attempts.filter((a) => a.status !== 'in_progress');
  // Per-question and per-topic use each student's latest finished attempt.
  const latest = new Map<string, (typeof finished)[number]>();
  for (const a of finished) latest.set(a.studentId, a);
  const perQuestion = questions.map((q, position) => {
    let answered = 0;
    let correct = 0;
    for (const a of latest.values()) {
      const ans = a.answers.find((x) => x.questionId === q.id);
      if (!ans || ans.pending) continue;
      if (isAnswered(q.kind, ans)) answered += 1;
      if (ans.correct) correct += 1;
    }
    const graded = [...latest.values()].filter((a) => {
      const ans = a.answers.find((x) => x.questionId === q.id);
      return a.questionOrder.includes(q.id) && !ans?.pending;
    }).length;
    return {
      id: q.id,
      position,
      prompt: q.prompt,
      kind: q.kind,
      difficulty: showDifficulty ? levelOf(q.difficulty) : null,
      topicName: q.topicId ? (topicName.get(q.topicId) ?? null) : null,
      answered,
      correct,
      percent: graded ? Math.round((correct / graded) * 100) : null,
    };
  });
  const topicAgg = new Map<string, { correct: number; total: number }>();
  let byDifficulty: ScoresByDifficulty = {};
  for (const a of latest.values()) {
    for (const q of questions) {
      const ans = a.answers.find((x) => x.questionId === q.id);
      if (!a.questionOrder.includes(q.id) || ans?.pending) continue;
      const ok = !!ans?.correct;
      if (q.topicId) {
        const cur = topicAgg.get(q.topicId) ?? { correct: 0, total: 0 };
        topicAgg.set(q.topicId, { correct: cur.correct + (ok ? 1 : 0), total: cur.total + 1 });
      }
      byDifficulty = addToScores(byDifficulty, q.difficulty, ok);
    }
  }

  const perStudent = studentIds.map((sid) => {
    const mine = finished.filter((a) => a.studentId === sid);
    const percents = mine.map((a) => percentOf(a.score, a.maxScore)).filter((p): p is number => p !== null);
    const last = attempts.filter((a) => a.studentId === sid).at(-1) ?? null;
    return {
      studentId: sid,
      name: people.find((p) => p.id === sid)?.name ?? 'Student',
      attempts: mine.length,
      bestPercent: percents.length ? Math.max(...percents) : null,
      lastAttemptId: last?.id ?? null,
      lastStatus: last?.status ?? null,
      submittedAt: last?.submittedAt ?? null,
      needsGrading: mine.some((a) => a.needsGrading),
      usedSec: last?.usedSec ?? null,
    };
  });
  const bests = perStudent.map((s) => s.bestPercent).filter((p): p is number => p !== null);
  const buckets = [
    { label: '0–19%', min: 0, max: 19 },
    { label: '20–39%', min: 20, max: 39 },
    { label: '40–59%', min: 40, max: 59 },
    { label: '60–79%', min: 60, max: 79 },
    { label: '80–100%', min: 80, max: 100 },
  ];
  const mix = mixOf(questions);
  return {
    itemId: item.id,
    title: item.title,
    status: item.status,
    closedAt: quiz.closedAt,
    timeLabel: timeLabel(settingsOf(quiz), questions),
    questionCount: questions.length,
    totalMarks: questions.reduce((n, q) => n + q.marks, 0),
    passMarkPct: quiz.passMarkPct,
    showDifficulty,
    mix: showDifficulty ? mix : null,
    overall: showDifficulty ? overallLevel(questions) : null,
    audience: audienceIds.length,
    submitted: latest.size,
    inProgress: new Set(attempts.filter((a) => a.status === 'in_progress').map((a) => a.studentId)).size,
    needsGrading: finished.filter((a) => a.needsGrading).length,
    averagePercent: bests.length ? Math.round(bests.reduce((a, b) => a + b, 0) / bests.length) : null,
    passRate:
      quiz.passMarkPct !== null && bests.length
        ? Math.round((bests.filter((p) => p >= (quiz.passMarkPct ?? 0)).length / bests.length) * 100)
        : null,
    distribution: buckets.map((b) => ({ label: b.label, count: bests.filter((p) => p >= b.min && p <= b.max).length })),
    perQuestion,
    perTopic: [...topicAgg].map(([topicId, v]) => ({
      topicId,
      name: topicName.get(topicId) ?? 'Topic',
      correct: v.correct,
      total: v.total,
      percent: v.total ? Math.round((v.correct / v.total) * 100) : 0,
    })),
    byDifficulty: showDifficulty && hasScores(byDifficulty) ? byDifficulty : null,
    students: perStudent.sort((a, b) => a.name.localeCompare(b.name)),
  };
}

/** Closes a quiz: no new attempts; in-progress attempts are submitted with what they have. */
export async function closeQuiz(ctx: TeacherContext, itemId: string): Promise<{ submitted: number }> {
  requireFeature(ctx, 'quizzes');
  const item = await getOwnedItem(ctx, itemId);
  if (item.type !== 'quiz') throw notFound('Quiz');
  const now = new Date();
  const open = await withTransaction(async (tx) => {
    await tx
      .update(quizzes)
      .set({ closedAt: now })
      .where(and(eq(quizzes.orgId, ctx.orgId), eq(quizzes.contentItemId, item.id)));
    return tx
      .select({ id: quizAttempts.id })
      .from(quizAttempts)
      .where(
        and(eq(quizAttempts.orgId, ctx.orgId), eq(quizAttempts.contentItemId, item.id), eq(quizAttempts.status, 'in_progress')),
      );
  });
  for (const a of open) await finalizeAttempt(a.id, { auto: true, now });
  await track(ctx, 'quizzes.closed', { submitted: open.length });
  return { submitted: open.length };
}

/** Reopens a closed quiz. */
export async function reopenQuiz(ctx: TeacherContext, itemId: string): Promise<void> {
  requireFeature(ctx, 'quizzes');
  const item = await getOwnedItem(ctx, itemId);
  if (item.type !== 'quiz') throw notFound('Quiz');
  await getDb()
    .update(quizzes)
    .set({ closedAt: null })
    .where(and(eq(quizzes.orgId, ctx.orgId), eq(quizzes.contentItemId, item.id)));
}

export interface TeacherQuizRow {
  itemId: string;
  title: string;
  status: string;
  questionCount: number;
  timeLabel: string;
  overall: 'easy' | 'medium' | 'hard' | null;
  mix: { easy: number; medium: number; hard: number } | null;
  shared: boolean;
  submitted: number;
  needsGrading: number;
  averagePercent: number | null;
  closedAt: Date | null;
  updatedAt: Date;
  source: string;
}

/** The teacher's quizzes with headline numbers (for /teach/quizzes). */
export async function listTeacherQuizzes(ctx: TeacherContext): Promise<TeacherQuizRow[]> {
  requireFeature(ctx, 'quizzes');
  const db = getDb();
  const items = await db
    .select()
    .from(contentItems)
    .where(
      and(
        eq(contentItems.orgId, ctx.orgId),
        eq(contentItems.ownerId, ctx.userId),
        eq(contentItems.type, 'quiz'),
        ne(contentItems.status, 'archived'),
      ),
    )
    .orderBy(desc(contentItems.updatedAt));
  const showDifficulty = isEnabled(ctx, 'difficulty');
  const rows: TeacherQuizRow[] = [];
  for (const item of items) {
    const loaded = await loadQuiz(ctx.orgId, item.id, db).catch(() => null);
    if (!loaded) continue;
    const { quiz, questions } = loaded;
    const attempts = await db
      .select({ studentId: quizAttempts.studentId, score: quizAttempts.score, maxScore: quizAttempts.maxScore, status: quizAttempts.status, needsGrading: quizAttempts.needsGrading })
      .from(quizAttempts)
      .where(and(eq(quizAttempts.orgId, ctx.orgId), eq(quizAttempts.quizId, quiz.id)));
    const [share] = await db
      .select({ id: contentShares.id })
      .from(contentShares)
      .where(and(eq(contentShares.orgId, ctx.orgId), eq(contentShares.contentItemId, item.id)))
      .limit(1);
    const best = new Map<string, number>();
    for (const a of attempts) {
      const p = percentOf(a.score, a.maxScore);
      if (a.status === 'in_progress' || p === null) continue;
      best.set(a.studentId, Math.max(best.get(a.studentId) ?? 0, p));
    }
    const mix = mixOf(questions);
    rows.push({
      itemId: item.id,
      title: item.title,
      status: item.status,
      questionCount: questions.length,
      timeLabel: timeLabel(settingsOf(quiz), questions),
      overall: showDifficulty ? overallLevel(questions) : null,
      mix: showDifficulty ? { easy: mix.easy, medium: mix.medium, hard: mix.hard } : null,
      shared: !!share,
      submitted: new Set(attempts.filter((a) => a.status !== 'in_progress').map((a) => a.studentId)).size,
      needsGrading: attempts.filter((a) => a.needsGrading).length,
      averagePercent: best.size ? Math.round([...best.values()].reduce((a, b) => a + b, 0) / best.size) : null,
      closedAt: quiz.closedAt,
      updatedAt: item.updatedAt,
      source: item.source,
    });
  }
  return rows;
}

/** Score by difficulty for one student across all their finished quizzes in this workspace (teacher view). */
export async function getStudentScoreByDifficulty(
  ctx: TeacherContext,
  studentId: string,
): Promise<ScoresByDifficulty | null> {
  if (!isEnabled(ctx, 'quizzes') || !isEnabled(ctx, 'difficulty')) return null;
  const db = getDb();
  const rows = await db
    .select({ byDifficulty: quizAttempts.byDifficulty })
    .from(quizAttempts)
    .innerJoin(contentItems, eq(contentItems.id, quizAttempts.contentItemId))
    .where(
      and(
        eq(quizAttempts.orgId, ctx.orgId),
        eq(quizAttempts.studentId, studentId),
        eq(contentItems.ownerId, ctx.userId),
        ne(quizAttempts.status, 'in_progress'),
      ),
    );
  const total = rows.reduce<ScoresByDifficulty>((acc, r) => mergeScores(acc, r.byDifficulty ?? {}), {});
  return hasScores(total) ? total : null;
}
