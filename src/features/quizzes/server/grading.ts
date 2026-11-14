import 'server-only';
import { and, asc, eq } from 'drizzle-orm';
import { contentItems, quizAttempts, quizzes, students } from '@/db/schema';
import type { TeacherContext } from '@/lib/context';
import { getDb, withTransaction } from '@/lib/db';
import { conflict, notFound, validation } from '@/lib/errors';
import { isEnabled } from '@/lib/features';
import { track } from '@/lib/usage';
import { percentOf, scoreAttempt } from '../lib/grading';
import { gradeAnswerSchema, type GradeAnswerInput } from '../schemas';
import { gradable, syncGrade } from './attempts';
import { loadQuiz } from './builder';

/**
 * Manual grading queue: long answers waiting for the teacher's marks. Feeds the dashboard's "Work to grade"
 * (agent W reads `listUngradedQuizAnswers` / `countUngradedQuizAnswers` through `@/features/quizzes`).
 * Returns nothing when `quizzes` is off for the teacher.
 */
export interface UngradedQuizAnswer {
  attemptId: string;
  itemId: string;
  quizTitle: string;
  questionId: string;
  questionNo: number;
  prompt: string;
  /** Model answer / marking notes (the question's explanation). */
  modelAnswer: string | null;
  answerText: string;
  marks: number;
  studentId: string;
  studentName: string;
  submittedAt: Date | null;
  href: string;
}

export async function listUngradedQuizAnswers(
  ctx: TeacherContext,
  options: { itemId?: string; limit?: number } = {},
): Promise<UngradedQuizAnswer[]> {
  if (!isEnabled(ctx, 'quizzes')) return [];
  const db = getDb();
  const rows = await db
    .select({ attempt: quizAttempts, title: contentItems.title, studentName: students.name })
    .from(quizAttempts)
    .innerJoin(contentItems, eq(contentItems.id, quizAttempts.contentItemId))
    .innerJoin(students, eq(students.id, quizAttempts.studentId))
    .where(
      and(
        eq(quizAttempts.orgId, ctx.orgId),
        eq(quizAttempts.needsGrading, true),
        eq(contentItems.ownerId, ctx.userId),
        options.itemId ? eq(contentItems.id, options.itemId) : undefined,
      ),
    )
    .orderBy(asc(quizAttempts.submittedAt));
  const out: UngradedQuizAnswer[] = [];
  const quizCache = new Map<string, Awaited<ReturnType<typeof loadQuiz>>>();
  for (const r of rows) {
    let loaded = quizCache.get(r.attempt.contentItemId);
    if (!loaded) {
      loaded = await loadQuiz(ctx.orgId, r.attempt.contentItemId, db);
      quizCache.set(r.attempt.contentItemId, loaded);
    }
    for (const ans of r.attempt.answers) {
      if (!ans.pending) continue;
      const q = loaded.questions.find((x) => x.id === ans.questionId);
      if (!q) continue;
      out.push({
        attemptId: r.attempt.id,
        itemId: r.attempt.contentItemId,
        quizTitle: r.title,
        questionId: q.id,
        questionNo: r.attempt.questionOrder.indexOf(q.id) + 1,
        prompt: q.prompt,
        modelAnswer: q.explanation,
        answerText: ans.text ?? '',
        marks: q.marks,
        studentId: r.attempt.studentId,
        studentName: r.studentName,
        submittedAt: r.attempt.submittedAt,
        href: `/teach/quizzes/grading?attempt=${r.attempt.id}`,
      });
      if (options.limit && out.length >= options.limit) return out;
    }
  }
  return out;
}

/** Number of long answers waiting for marks (0 when quizzes is off). */
export async function countUngradedQuizAnswers(ctx: TeacherContext): Promise<number> {
  return (await listUngradedQuizAnswers(ctx)).length;
}

/** Gives marks (and optional feedback) to one long answer. When none are left, the attempt is scored. */
export async function gradeQuizAnswer(ctx: TeacherContext, raw: GradeAnswerInput): Promise<{ remaining: number; percent: number | null }> {
  const input = gradeAnswerSchema.parse(raw);
  if (!isEnabled(ctx, 'quizzes')) throw notFound('Attempt');
  const result = await withTransaction(async (tx) => {
    const [row] = await tx
      .select({ attempt: quizAttempts, item: contentItems })
      .from(quizAttempts)
      .innerJoin(contentItems, eq(contentItems.id, quizAttempts.contentItemId))
      .where(
        and(
          eq(quizAttempts.orgId, ctx.orgId),
          eq(quizAttempts.id, input.attemptId),
          eq(contentItems.ownerId, ctx.userId),
        ),
      )
      .for('update', { of: quizAttempts });
    if (!row) throw notFound('Attempt');
    const { attempt, item } = row;
    if (attempt.status === 'in_progress') throw conflict('This attempt is still in progress.');
    const { questions } = await loadQuiz(ctx.orgId, item.id, tx);
    const question = questions.find((q) => q.id === input.questionId);
    if (!question || question.kind !== 'long') throw notFound('Question');
    if (input.earned > question.marks) {
      throw validation({ earned: [`At most ${question.marks} mark${question.marks === 1 ? '' : 's'}`] });
    }
    const answers = attempt.answers.map((a) =>
      a.questionId === question.id
        ? { ...a, earned: input.earned, pending: false, feedback: input.feedback ?? undefined }
        : a,
    );
    if (!answers.some((a) => a.questionId === question.id)) throw notFound('Answer');
    const ordered = attempt.questionOrder.flatMap((id) => questions.find((q) => q.id === id) ?? []);
    const scored = scoreAttempt(ordered.map(gradable), answers);
    const [quizRow] = await tx.select().from(quizzes).where(eq(quizzes.id, attempt.quizId)).limit(1);
    const pct = percentOf(scored.score, scored.maxScore);
    const [updated] = await tx
      .update(quizAttempts)
      .set({
        answers: scored.answers,
        score: scored.score,
        maxScore: scored.maxScore,
        correctCount: scored.correctCount,
        byDifficulty: scored.byDifficulty,
        needsGrading: scored.needsGrading,
        gradedAt: scored.needsGrading ? null : new Date(),
        gradedById: ctx.userId,
        passed:
          scored.needsGrading || !quizRow || quizRow.passMarkPct === null || pct === null
            ? null
            : pct >= quizRow.passMarkPct,
      })
      .where(eq(quizAttempts.id, attempt.id))
      .returning();
    if (updated && !scored.needsGrading) await syncGrade(tx, updated, item);
    return { remaining: scored.answers.filter((a) => a.pending).length, percent: scored.needsGrading ? null : pct };
  });
  await track(ctx, 'quizzes.answer_graded');
  return result;
}
