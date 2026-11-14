import 'server-only';
import { and, asc, eq, inArray, isNotNull, isNull, or, sql } from 'drizzle-orm';
import {
  assignments,
  contentItems,
  files,
  grades,
  quizAttempts,
  students,
  submissions,
} from '@/db/schema';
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
  /** Marks the item is out of (null when unknown). */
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
    marks: r.marks,
  }));
}

/**
 * Quiz answers that need a teacher's marks (shared-table contract with `quizzes`): a submitted attempt whose
 * `score` is still null after auto-grading means it contains answers only a person can mark.
 * Counted only when `quizzes` is on for the teacher.
 */
async function quizAnswersToGrade(ctx: TeacherContext, db: Db): Promise<GradingQueueItem[]> {
  if (!isEnabled(ctx, 'quizzes')) return [];
  const rows = await db
    .select({
      id: quizAttempts.id,
      title: contentItems.title,
      studentId: students.id,
      studentName: students.name,
      submittedAt: quizAttempts.submittedAt,
      maxScore: quizAttempts.maxScore,
    })
    .from(quizAttempts)
    .innerJoin(contentItems, eq(contentItems.id, quizAttempts.contentItemId))
    .innerJoin(students, eq(students.id, quizAttempts.studentId))
    .where(
      and(
        eq(quizAttempts.orgId, ctx.orgId),
        eq(contentItems.ownerId, ctx.userId),
        inArray(quizAttempts.status, ['submitted', 'auto_submitted']),
        isNull(quizAttempts.score),
      ),
    )
    .orderBy(asc(quizAttempts.submittedAt));
  return rows.map((r) => ({
    kind: 'quiz',
    id: r.id,
    title: r.title,
    studentId: r.studentId,
    studentName: r.studentName,
    submittedAt: r.submittedAt,
    late: false,
    regrade: false,
    href: `/teach/quizzes?attempt=${r.id}`,
    assignmentId: null,
    marks: r.maxScore,
  }));
}

export async function gradingQueue(ctx: TeacherContext, db: Db = getDb()): Promise<GradingQueueItem[]> {
  requireFeature(ctx, 'assignments');
  const [subs, quiz] = await Promise.all([submissionsToGrade(ctx, db), quizAnswersToGrade(ctx, db)]);
  return [...subs, ...quiz].sort(
    (a, b) => (a.submittedAt?.getTime() ?? 0) - (b.submittedAt?.getTime() ?? 0),
  );
}

/** The "Work to grade" counter: queue size, distinct items and the oldest wait. */
export async function workToGradeSummary(ctx: TeacherContext, db: Db = getDb()) {
  const queue = await gradingQueue(ctx, db);
  const items = new Set(queue.map((q) => (q.kind === 'submission' ? `a:${q.assignmentId}` : `q:${q.title}`)));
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
    await tx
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
      .where(eq(submissions.id, s.id));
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
