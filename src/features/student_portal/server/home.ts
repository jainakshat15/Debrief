import 'server-only';
import { cache } from 'react';
import { and, asc, desc, eq, inArray, isNotNull, isNull } from 'drizzle-orm';
import {
  batches,
  batchTeachers,
  classBatches,
  classes,
  classSummaries,
  enrollments,
  grades,
  organizations,
  students,
  users,
} from '@/db/schema';
import { listStudentWork, type WorkState } from '@/features/assignments';
import { listStudentQuizzes, quizItemsWithVisibleResults } from '@/features/quizzes';
import type { StudentContext } from '@/lib/context';
import { getDb, type Db } from '@/lib/db';
import { notFound } from '@/lib/errors';
import { studentFeaturesFor } from '@/lib/features/engine';
import type { FeatureKey } from '@/lib/features/keys';
import { endEnrollment } from '@/lib/tenancy';
import { studentTodos } from './todos';

/**
 * Data for the blocks on the student home (/learn). Every query is scoped to the student's own roster ids and
 * enrolled batches, and to the teachers who have the block's feature (student side) AND the student portal on —
 * a teacher who turned a feature off leaves no trace on the home page.
 */

export interface Owner {
  teacherId: string;
  orgId: string;
}

/** The student's teachers for whom `feature` (student side) and the portal are on. */
export async function portalOwners(ctx: StudentContext, feature: FeatureKey): Promise<Owner[]> {
  const out: Owner[] = [];
  for (const t of ctx.teachers) {
    const side = await studentFeaturesFor(t);
    if (side.portal && side.features.has(feature)) out.push(t);
  }
  return out;
}

const ownerKey = (o: { teacherId: string; orgId: string }) => `${o.teacherId}|${o.orgId}`;
const allBatchIds = (ctx: StudentContext) => ctx.rosters.flatMap((r) => r.batchIds);

// ---------------------------------------------------------------- due work (assignments + quizzes)

export interface DueItem {
  id: string;
  /** `todo` = a class to-do (student action item from the class summary) with a due date. */
  kind: 'assignment' | 'quiz' | 'todo';
  title: string;
  dueAt: string | null;
  overdue: boolean;
  marks: number | null;
  teacherName: string;
  /** The class the work belongs to (assignments set from a class). */
  classTitle: string | null;
  href: string;
  /** Extra state worth a badge: a redo the teacher asked for, or a quiz the student already started. */
  note: 'redo' | 'in_progress' | null;
}

/** Assignment states that still need the student to hand something in. */
const OPEN_WORK: ReadonlySet<WorkState> = new Set<WorkState>(['assigned', 'missing', 'returned']);

/**
 * "Due next" / "To do": assignments not handed in (or sent back for a redo) and quizzes not attempted yet (or in
 * progress), soonest deadline first. Built on the owning features' public APIs (`listStudentWork`,
 * `listStudentQuizzes`) so their rules (extended deadlines, closed quizzes, open dates…) live in one place, then
 * scoped per teacher: assignments only from teachers with `assignments` + the portal on, quizzes only from teachers
 * with `quizzes` + the portal on. Cached per request (the overview and the "Due next" block both read it).
 */
export const dueWork = cache(async (ctx: StudentContext, now: Date = new Date()): Promise<DueItem[]> => {
  const [asgOwners, quizOwners, todoOwners] = await Promise.all([
    portalOwners(ctx, 'assignments'),
    portalOwners(ctx, 'quizzes'),
    portalOwners(ctx, 'summaries'),
  ]);
  const asgOk = new Set(asgOwners.map(ownerKey));
  const quizOk = new Set(quizOwners.map(ownerKey));
  const [work, quizRows, todos] = await Promise.all([
    asgOk.size ? listStudentWork(ctx, now) : Promise.resolve([]),
    quizOk.size ? listStudentQuizzes(ctx) : Promise.resolve([]),
    // Class to-dos with a due date (studentTodos re-checks summaries + portal per class teacher).
    todoOwners.length ? studentTodos(ctx) : Promise.resolve([]),
  ]);
  const out: DueItem[] = [];
  for (const { assignment: a, submission, state, teacherName, classTitle } of work) {
    if (a.status !== 'published' || !OPEN_WORK.has(state)) continue;
    if (!asgOk.has(ownerKey({ teacherId: a.teacherId, orgId: a.orgId }))) continue;
    const due = submission?.extendedDueAt ?? a.dueAt;
    out.push({
      id: a.id,
      kind: 'assignment',
      title: a.title,
      dueAt: due?.toISOString() ?? null,
      overdue: due !== null && due.getTime() < now.getTime(),
      marks: a.marks,
      teacherName,
      classTitle: classTitle ?? null,
      href: `/learn/assignments/${a.id}`,
      note: state === 'returned' ? 'redo' : null,
    });
  }
  for (const q of quizRows) {
    if (q.state !== 'todo' && q.state !== 'in_progress') continue;
    if (!quizOk.has(ownerKey(q))) continue;
    out.push({
      id: q.itemId,
      kind: 'quiz',
      title: q.title,
      dueAt: q.dueAt?.toISOString() ?? null,
      overdue: false,
      marks: q.totalMarks,
      teacherName: q.teacherName,
      classTitle: null,
      href: q.inProgressAttemptId
        ? `/learn/quizzes/${q.itemId}/take/${q.inProgressAttemptId}`
        : `/learn/quizzes/${q.itemId}`,
      note: q.state === 'in_progress' ? 'in_progress' : null,
    });
  }
  const openTodos = todos.filter((t) => !t.done && t.dueAt);
  const todoTeachers = [...new Set(openTodos.map((t) => t.teacherId))];
  const teacherNames = new Map(
    todoTeachers.length
      ? (
          await getDb().select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, todoTeachers))
        ).map((u) => [u.id, u.name])
      : [],
  );
  for (const t of openTodos) {
    if (!t.dueAt) continue;
    out.push({
      id: t.id,
      kind: 'todo',
      title: t.text,
      dueAt: t.dueAt.toISOString(),
      overdue: t.dueAt.getTime() < now.getTime(),
      marks: null,
      teacherName: teacherNames.get(t.teacherId) ?? '',
      classTitle: t.classTitle,
      href: `/learn/classes/${t.classId}?tab=details`,
      note: null,
    });
  }
  return out.sort((a, b) => (a.dueAt ?? '9999').localeCompare(b.dueAt ?? '9999'));
});

// ---------------------------------------------------------------- latest summaries

export interface LatestSummary {
  classId: string;
  title: string;
  tldr: string | null;
  at: string;
  teacherName: string;
}

export async function latestSummaries(ctx: StudentContext, db: Db = getDb()): Promise<LatestSummary[]> {
  const owners = new Set((await portalOwners(ctx, 'summaries')).map(ownerKey));
  const batchIds = allBatchIds(ctx);
  if (owners.size === 0 || batchIds.length === 0) return [];
  const rows = await db
    .selectDistinct({
      classId: classes.id,
      orgId: classes.orgId,
      teacherId: classes.teacherId,
      title: classes.title,
      tldr: classSummaries.tldr,
      at: classSummaries.generatedAt,
      startsAt: classes.startsAt,
      sections: classes.sections,
      teacherName: users.name,
    })
    .from(classSummaries)
    .innerJoin(classes, eq(classes.id, classSummaries.classId))
    .innerJoin(classBatches, eq(classBatches.classId, classes.id))
    .innerJoin(users, eq(users.id, classes.teacherId))
    .where(
      and(
        eq(classSummaries.status, 'ready'),
        eq(classes.status, 'ready'),
        isNotNull(classes.reviewedAt),
        inArray(classBatches.batchId, batchIds),
      ),
    )
    .orderBy(desc(classes.startsAt))
    .limit(20);
  return rows
    .filter((r) => owners.has(ownerKey(r)) && r.sections?.summary !== false)
    .slice(0, 3)
    .map((r) => ({
      classId: r.classId,
      title: r.title,
      tldr: r.tldr,
      at: (r.at ?? r.startsAt).toISOString(),
      teacherName: r.teacherName,
    }));
}

// ---------------------------------------------------------------- marks so far

export interface MarksSoFar {
  earned: number;
  possible: number;
  recent: { id: string; title: string; score: number; maxScore: number; gradedAt: string }[];
}

export async function marksSoFar(ctx: StudentContext, db: Db = getDb()): Promise<MarksSoFar | null> {
  const [asg, quiz] = await Promise.all([portalOwners(ctx, 'assignments'), portalOwners(ctx, 'quizzes')]);
  if (asg.length === 0 && quiz.length === 0) return null;
  const asgOk = new Set(asg.map(ownerKey));
  const quizOk = new Set(quiz.map(ownerKey));
  const rows = await db
    .select({
      id: grades.id,
      orgId: grades.orgId,
      teacherId: grades.teacherId,
      source: grades.source,
      title: grades.title,
      score: grades.score,
      maxScore: grades.maxScore,
      gradedAt: grades.gradedAt,
      sourceId: grades.sourceId,
    })
    .from(grades)
    .where(inArray(grades.studentId, ctx.studentIds))
    .orderBy(desc(grades.gradedAt));
  // Quiz grades stay hidden while the quiz hides results.
  const quizVisible = await quizItemsWithVisibleResults(rows.filter((r) => r.source === 'quiz').map((r) => r.sourceId));
  const visible = rows.filter((r) => {
    if (!r.teacherId) return false;
    if (r.source === 'quiz' && !quizVisible.has(r.sourceId)) return false;
    const k = ownerKey({ teacherId: r.teacherId, orgId: r.orgId });
    return r.source === 'quiz' || r.source === 'practice' ? quizOk.has(k) : asgOk.has(k);
  });
  const round = (n: number) => Math.round(n * 10) / 10;
  return {
    earned: round(visible.reduce((s, r) => s + r.score, 0)),
    possible: round(visible.reduce((s, r) => s + r.maxScore, 0)),
    recent: visible.slice(0, 3).map((r) => ({
      id: r.id,
      title: r.title,
      score: r.score,
      maxScore: r.maxScore,
      gradedAt: r.gradedAt.toISOString(),
    })),
  };
}

// ---------------------------------------------------------------- batches with teachers (core, always shown)

export interface MyBatch {
  batchId: string;
  name: string;
  orgId: string;
  orgName: string;
  teachers: string[];
  /** The student can't open this teacher's items in /learn (they get emails instead). */
  emailOnly: boolean;
}

export async function myBatches(ctx: StudentContext, db: Db = getDb()): Promise<MyBatch[]> {
  const batchIds = allBatchIds(ctx);
  if (batchIds.length === 0) return [];
  const rows = await db
    .select({
      batchId: batches.id,
      name: batches.name,
      orgId: batches.orgId,
      orgName: organizations.name,
      teacherId: batchTeachers.userId,
      teacherName: users.name,
    })
    .from(batches)
    .innerJoin(organizations, eq(organizations.id, batches.orgId))
    .leftJoin(batchTeachers, eq(batchTeachers.batchId, batches.id))
    .leftJoin(users, eq(users.id, batchTeachers.userId))
    .where(and(inArray(batches.id, batchIds), isNull(batches.archivedAt)))
    .orderBy(asc(organizations.name), asc(batches.name));
  const portal = new Map<string, boolean>();
  for (const t of ctx.teachers) portal.set(ownerKey(t), (await studentFeaturesFor(t)).portal);
  const out = new Map<string, MyBatch>();
  for (const r of rows) {
    const b = out.get(r.batchId) ?? {
      batchId: r.batchId,
      name: r.name,
      orgId: r.orgId,
      orgName: r.orgName,
      teachers: [],
      emailOnly: true,
    };
    if (r.teacherId && r.teacherName) {
      b.teachers.push(r.teacherName);
      if (portal.get(ownerKey({ teacherId: r.teacherId, orgId: r.orgId }))) b.emailOnly = false;
    }
    out.set(r.batchId, b);
  }
  return [...out.values()];
}

/** Student leaves a batch (their enrollment is marked removed; their past work stays with the teacher). */
export async function leaveBatch(ctx: StudentContext, batchId: string, db: Db = getDb()): Promise<{ name: string }> {
  const [row] = await db
    .select({ studentId: enrollments.studentId, orgId: enrollments.orgId, name: batches.name })
    .from(enrollments)
    .innerJoin(batches, eq(batches.id, enrollments.batchId))
    .innerJoin(students, eq(students.id, enrollments.studentId))
    .where(
      and(
        eq(enrollments.batchId, batchId),
        inArray(enrollments.studentId, ctx.studentIds),
        eq(enrollments.status, 'active'),
        eq(students.userId, ctx.userId),
      ),
    )
    .limit(1);
  if (!row) throw notFound('Batch');
  // Ends the enrollment and withdraws the invites to the batch's upcoming classes.
  await endEnrollment({ orgId: row.orgId, batchId, studentId: row.studentId }, db);
  return { name: row.name };
}
