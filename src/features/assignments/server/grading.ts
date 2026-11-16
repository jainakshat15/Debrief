import 'server-only';
import { and, asc, eq, inArray, isNotNull, isNull, or, sql } from 'drizzle-orm';
import { assignments, files, grades, students, submissions } from '@/db/schema';
import { listUngradedQuizAnswers } from '@/features/quizzes';
import type { TeacherContext } from '@/lib/context';
import { getDb, withTransaction, type Db } from '@/lib/db';
import { conflict, notFound, validation } from '@/lib/errors';
import { isEnabled, requireFeature } from '@/lib/features';
import { enqueue } from '@/lib/jobs';
import { notify } from '@/lib/notifications';
import { track } from '@/lib/usage';
import { applyLatePenalty, canTransition, rubricTotal, TRANSITION_MESSAGES } from '../policy';

/** Grading: the "Work to grade" queue, the side-by-side viewer, grading, bulk grading and returning work. */

export interface GradingQueueItem {
  kind: 'submission' | 'quiz';
  id: string;
  title: string;
  studentId: string;
  studentName: string;
  submittedAt: Date | null;
  late: boolean;
  regrade: boolean;
  href: string;
  assignmentId: string | null;
  /** The quiz (content item id) for quiz items. */
  quizItemId: string | null;
  /** Marks the item is out of (quiz items: the marks still to give). Null when unknown. */
  marks: number | null;
}

/** Submissions waiting for marks (and open regrade requests) on the teacher's assignments, oldest first. */
async function submissionsToGrade(ctx: TeacherContext, db: Db): Promise<GradingQueueItem[]> {
  const rows = await db
    .select({
      id: submissions.id,
      assignmentId: assignments.id,
      title: assignments.title,
      studentId: students.id,
      studentName: students.name,
      submittedAt: submissions.submittedAt,
      late: submissions.late,
      status: submissions.status,
      regradeRequestedAt: submissions.regradeRequestedAt,
      marks: assignments.marks,
    })
    .from(submissions)
    .innerJoin(assignments, eq(assignments.id, submissions.assignmentId))
    .innerJoin(students, eq(students.id, submissions.studentId))
    .where(
      and(
        eq(submissions.orgId, ctx.orgId),
        eq(assignments.orgId, ctx.orgId),
        eq(assignments.teacherId, ctx.userId),
        or(
          eq(submissions.status, 'submitted'),
          and(
            eq(submissions.status, 'graded'),
            isNotNull(submissions.regradeRequestedAt),
            isNull(submissions.regradeResolvedAt),
          ),
        ),
      ),
    )
    .orderBy(asc(submissions.submittedAt));
  return rows.map((r) => ({
    kind: 'submission',
    id: r.id,
    title: r.title,
    studentId: r.studentId,
    studentName: r.studentName,
    submittedAt: r.regradeRequestedAt && r.status === 'graded' ? r.regradeRequestedAt : r.submittedAt,
    late: r.late,
    regrade: r.status === 'graded',
    href: `/teach/grading/${r.id}`,
    assignmentId: r.assignmentId,
    quizItemId: null,
    marks: r.marks,
  }));
}

/**
 * Quiz attempts with written answers waiting for the teacher's marks, read through the quizzes public API
 * (`listUngradedQuizAnswers`, which owns the rules and the grading link). One queue item per attempt: its pending
 * answers are grouped and `marks` is the marks still to give. Only when `quizzes` is on for the teacher.
 */
async function quizAnswersToGrade(ctx: TeacherContext): Promise<GradingQueueItem[]> {
  if (!isEnabled(ctx, 'quizzes')) return [];
  const answers = await listUngradedQuizAnswers(ctx);
  const byAttempt = new Map<string, GradingQueueItem>();
  for (const a of answers) {
    const item = byAttempt.get(a.attemptId);
    if (item) {
      item.marks = (item.marks ?? 0) + a.marks;
      continue;
    }
    byAttempt.set(a.attemptId, {
      kind: 'quiz',
      id: a.attemptId,
      title: a.quizTitle,
      studentId: a.studentId,
      studentName: a.studentName,
      submittedAt: a.submittedAt,
      late: false,
      regrade: false,
      href: a.href,
      assignmentId: null,
      quizItemId: a.itemId,
      marks: a.marks,
    });
  }
  return [...byAttempt.values()];
}

/** Grouping key for "N items": one per assignment, one per quiz. */
export function queueItemKey(q: Pick<GradingQueueItem, 'kind' | 'assignmentId' | 'quizItemId' | 'id'>): string {
  return q.kind === 'submission' ? `a:${q.assignmentId ?? q.id}` : `q:${q.quizItemId ?? q.id}`;
}

export async function gradingQueue(ctx: TeacherContext, db: Db = getDb()): Promise<GradingQueueItem[]> {
  requireFeature(ctx, 'assignments');
  const [subs, quiz] = await Promise.all([submissionsToGrade(ctx, db), quizAnswersToGrade(ctx)]);
  return [...subs, ...quiz].sort(
    (a, b) => (a.submittedAt?.getTime() ?? 0) - (b.submittedAt?.getTime() ?? 0),
  );
}

/** The "Work to grade" counter: queue size, distinct items and the oldest wait. */
export async function workToGradeSummary(ctx: TeacherContext, db: Db = getDb()) {
  const queue = await gradingQueue(ctx, db);
  const items = new Set(queue.map(queueItemKey));
  return {
    count: queue.length,
    items: items.size,
    oldestAt: queue[0]?.submittedAt ?? null,
  };
}

async function loadOwnSubmission(ctx: TeacherContext, submissionId: string, db: Db = getDb()) {
  const [row] = await db
    .select({ submission: submissions, assignment: assignments, student: students })
    .from(submissions)
    .innerJoin(assignments, eq(assignments.id, submissions.assignmentId))
    .innerJoin(students, eq(students.id, submissions.studentId))
    .where(
      and(
        eq(submissions.orgId, ctx.orgId),
        eq(submissions.id, submissionId),
        eq(assignments.teacherId, ctx.userId),
      ),
    )
    .limit(1);
  if (!row) throw notFound('Submission');
  return row;
}

/** Everything the side-by-side viewer needs, with neighbours in the same assignment for "Next". */
export async function submissionForGrading(ctx: TeacherContext, submissionId: string) {
  requireFeature(ctx, 'assignments');
  const db = getDb();
  const row = await loadOwnSubmission(ctx, submissionId, db);
  const fileRows = row.submission.fileIds.length
    ? await db
        .select({ id: files.id, filename: files.filename, mimeType: files.mimeType, sizeBytes: files.sizeBytes })
        .from(files)
        .where(and(eq(files.orgId, ctx.orgId), inArray(files.id, row.submission.fileIds)))
    : [];
  const siblings = await db
    .select({ id: submissions.id, status: submissions.status, name: students.name })
    .from(submissions)
    .innerJoin(students, eq(students.id, submissions.studentId))
    .where(
      and(
        eq(submissions.assignmentId, row.assignment.id),
        inArray(submissions.status, ['submitted', 'graded', 'returned']),
      ),
    )
    .orderBy(asc(students.name));
  const index = siblings.findIndex((s) => s.id === submissionId);
  const nextToGrade =
    siblings.slice(index + 1).find((s) => s.status === 'submitted') ??
    siblings.slice(0, Math.max(0, index)).find((s) => s.status === 'submitted') ??
    null;
  return {
    ...row,
    files: fileRows,
    position: { index: index + 1, total: siblings.length },
    nextToGradeId: nextToGrade?.id ?? null,
  };
}

function submittedAtIs(at: Date | null) {
  return at ? eq(submissions.submittedAt, at) : isNull(submissions.submittedAt);
}

async function writeGrade(
  ctx: TeacherContext,
  input: { submissionId: string; score: number; rubricScores: Record<string, number> | null; feedback: string },
) {
  const row = await loadOwnSubmission(ctx, input.submissionId);
  const { submission: s, assignment: a, student } = row;
  if (!canTransition(s.status, 'grade')) throw conflict(TRANSITION_MESSAGES.grade);
  let raw = input.score;
  if (a.rubric?.length && input.rubricScores) {
    for (const c of a.rubric) {
      const v = input.rubricScores[c.id] ?? 0;
      if (v > c.points) throw validation({ [`rubric.${c.id}`]: [`Up to ${c.points} marks`] });
    }
    raw = rubricTotal(a.rubric, input.rubricScores);
  }
  if (raw > a.marks) throw validation({ score: [`Up to ${a.marks} marks`] });
  const score = applyLatePenalty(raw, s.late ? s.penaltyPct : 0, a.marks);
  const now = new Date();
  const wasRegrade = s.status === 'graded';
  await withTransaction(async (tx) => {
    const graded = await tx
      .update(submissions)
      .set({
        status: 'graded',
        rawScore: raw,
        score,
        rubricScores: input.rubricScores,
        feedback: input.feedback || null,
        gradedAt: now,
        gradedById: ctx.userId,
        returnedAt: null,
        regradeResolvedAt: s.regradeRequestedAt ? now : s.regradeResolvedAt,
      })
      // Compare-and-set: the student may have handed in a new version since this one was opened for grading.
      .where(and(eq(submissions.id, s.id), eq(submissions.status, s.status), submittedAtIs(s.submittedAt)))
      .returning({ id: submissions.id });
    if (!graded.length) throw conflict('The student just handed in a new version. Reload and grade that one.');
    await tx
      .insert(grades)
      .values({
        orgId: ctx.orgId,
        studentId: s.studentId,
        teacherId: ctx.userId,
        source: 'assignment',
        sourceId: s.id,
        title: a.title,
        classId: a.classId,
        topicIds: a.topicIds,
        score,
        maxScore: a.marks,
        gradedAt: now,
      })
      .onConflictDoUpdate({
        target: [grades.source, grades.sourceId, grades.studentId],
        set: { score, maxScore: a.marks, title: a.title, gradedAt: now, topicIds: a.topicIds },
      });
  });
  return { assignment: a, student, score, wasRegrade };
}

async function afterGrades(ctx: TeacherContext, graded: Awaited<ReturnType<typeof writeGrade>>[]) {
  for (const g of graded) {
    if (!g.student.userId) continue;
    await notify({
      feature: 'assignments',
      type: 'assignments.graded',
      orgId: ctx.orgId,
      teacherId: ctx.userId,
      audience: 'student',
      userIds: [g.student.userId],
      title: `${g.wasRegrade ? 'Regraded' : 'Graded'}: “${g.assignment.title}”`,
      body: `You got ${g.score} / ${g.assignment.marks}.`,
      href: `/learn/assignments/${g.assignment.id}`,
      email: { actionLabel: 'See your grade' },
    });
  }
  // Optional integration: refresh falling-behind flags when insights is on (by job name; no import).
  if (graded.length && isEnabled(ctx, 'student_insights')) {
    const bucket = Math.floor(Date.now() / 300_000);
    await enqueue(
      'student_insights.compute',
      { orgId: ctx.orgId, teacherId: ctx.userId },
      {
        delayMs: 60_000,
        dedupeKey: `student_insights.compute:${ctx.orgId}:${ctx.userId}:${bucket}`,
        orgId: ctx.orgId,
        teacherId: ctx.userId,
      },
    );
  }
  await track(ctx, 'assignments.graded', {}, { quantity: graded.length });
}

export async function gradeSubmission(
  ctx: TeacherContext,
  input: { submissionId: string; score: number; rubricScores: Record<string, number> | null; feedback: string },
) {
  requireFeature(ctx, 'assignments');
  const result = await writeGrade(ctx, input);
  await afterGrades(ctx, [result]);
  return { score: result.score, marks: result.assignment.marks };
}

/** Same marks and feedback for many submissions (e.g. full marks for everyone who handed in on time). */
export async function bulkGrade(
  ctx: TeacherContext,
  input: { submissionIds: string[]; score: number; feedback: string },
) {
  requireFeature(ctx, 'assignments');
  const graded: Awaited<ReturnType<typeof writeGrade>>[] = [];
  const skipped: string[] = [];
  for (const submissionId of [...new Set(input.submissionIds)]) {
    try {
      graded.push(await writeGrade(ctx, { submissionId, score: input.score, rubricScores: null, feedback: input.feedback }));
    } catch (error) {
      if (error instanceof Error && 'code' in error && (error.code === 'CONFLICT' || error.code === 'NOT_FOUND')) {
        skipped.push(submissionId);
        continue;
      }
      throw error;
    }
  }
  await afterGrades(ctx, graded);
  return { graded: graded.length, skipped: skipped.length };
}

/** Hands work back for a redo: the student can submit again; the grade (if any) is cleared. */
export async function returnSubmission(ctx: TeacherContext, input: { submissionId: string; feedback: string }) {
  requireFeature(ctx, 'assignments');
  const { submission: s, assignment: a, student } = await loadOwnSubmission(ctx, input.submissionId);
  if (!canTransition(s.status, 'return')) throw conflict(TRANSITION_MESSAGES.return);
  const now = new Date();
  await withTransaction(async (tx) => {
    await tx
      .update(submissions)
      .set({
        status: 'returned',
        feedback: input.feedback,
        returnedAt: now,
        score: null,
        rawScore: null,
        gradedAt: null,
        regradeResolvedAt: s.regradeRequestedAt ? now : s.regradeResolvedAt,
      })
      .where(eq(submissions.id, s.id));
    await tx
      .delete(grades)
      .where(and(eq(grades.source, 'assignment'), eq(grades.sourceId, s.id), eq(grades.studentId, s.studentId)));
  });
  if (student.userId) {
    await notify({
      feature: 'assignments',
      type: 'assignments.returned',
      orgId: ctx.orgId,
      teacherId: ctx.userId,
      audience: 'student',
      userIds: [student.userId],
      title: `Please redo “${a.title}”`,
      body: input.feedback,
      href: `/learn/assignments/${a.id}`,
      email: { actionLabel: 'Open assignment' },
    });
  }
  await track(ctx, 'assignments.returned');
}

/** Counts used by tests and the dashboard: how many graded rows the ledger has for a student. */
export async function gradeLedgerCount(orgId: string, studentId: string) {
  const [row] = await getDb()
    .select({ n: sql<number>`count(*)::int` })
    .from(grades)
    .where(and(eq(grades.orgId, orgId), eq(grades.studentId, studentId)));
  return row?.n ?? 0;
}
