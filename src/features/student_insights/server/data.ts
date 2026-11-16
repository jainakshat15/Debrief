import 'server-only';
import { and, eq, inArray, isNull, max, or } from 'drizzle-orm';
import {
  assignmentAudiences,
  assignments,
  attendance,
  batches,
  batchTeachers,
  classes,
  enrollments,
  grades,
  insightSettings,
  quizAttempts,
  students,
  submissions,
  users,
} from '@/db/schema';
import { getDb, type Db } from '@/lib/db';
import type { FeatureKey } from '@/lib/features/keys';
import { DEFAULT_THRESHOLDS, type RiskInput, type RiskThresholds } from '../risk';

/**
 * Data behind student insights, read straight from the shared tables (scoped by workspace and teacher).
 * "My students" = students actively enrolled in a batch the teacher teaches (batch_teachers) in the workspace.
 * Each source is read only when its feature is on for the teacher: assignments (missed work, marks),
 * quizzes (marks, activity), attendance (attendance rate).
 */
export interface InsightScope {
  orgId: string;
  teacherId: string;
  features: ReadonlySet<FeatureKey>;
}

export interface MyStudent {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  userId: string | null;
  joinedAt: Date;
  /** When the last portal invite email went out (null: never invited). */
  invitedAt: Date | null;
  batches: { id: string; name: string; kind: 'cohort' | 'group' }[];
}

export async function myStudents(scope: InsightScope, db: Db = getDb()): Promise<MyStudent[]> {
  const rows = await db
    .select({
      id: students.id,
      name: students.name,
      email: students.email,
      phone: students.phone,
      userId: students.userId,
      joinedAt: students.createdAt,
      invitedAt: students.invitedAt,
      batchId: batches.id,
      batchName: batches.name,
      batchKind: batches.kind,
    })
    .from(batchTeachers)
    .innerJoin(batches, eq(batches.id, batchTeachers.batchId))
    .innerJoin(enrollments, and(eq(enrollments.batchId, batches.id), eq(enrollments.status, 'active')))
    .innerJoin(students, eq(students.id, enrollments.studentId))
    .where(
      and(
        eq(batchTeachers.orgId, scope.orgId),
        eq(batchTeachers.userId, scope.teacherId),
        isNull(batches.archivedAt),
        isNull(students.archivedAt),
      ),
    );
  const byId = new Map<string, MyStudent>();
  for (const r of rows) {
    const s =
      byId.get(r.id) ??
      ({
        id: r.id,
        name: r.name,
        email: r.email,
        phone: r.phone,
        userId: r.userId,
        joinedAt: r.joinedAt,
        invitedAt: r.invitedAt,
        batches: [],
      } as MyStudent);
    s.batches.push({ id: r.batchId, name: r.batchName, kind: r.batchKind });
    byId.set(r.id, s);
  }
  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Roster students of the workspace who are in no (live) batch: no active enrollment in a batch that isn't archived.
 * Workspace owners/admins see all of them; other teachers only the ones they added themselves (they can't manage
 * anyone else's roster rows). Not "my students" for flags — they only appear on the Students page and profile.
 */
export async function unbatchedStudents(
  scope: InsightScope & { isOrgAdmin: boolean },
  db: Db = getDb(),
): Promise<MyStudent[]> {
  const conds = [eq(students.orgId, scope.orgId), isNull(students.archivedAt)];
  if (!scope.isOrgAdmin) conds.push(eq(students.addedById, scope.teacherId));
  const roster = await db
    .select({
      id: students.id,
      name: students.name,
      email: students.email,
      phone: students.phone,
      userId: students.userId,
      joinedAt: students.createdAt,
      invitedAt: students.invitedAt,
    })
    .from(students)
    .where(and(...conds));
  if (!roster.length) return [];
  const enrolled = await db
    .selectDistinct({ studentId: enrollments.studentId })
    .from(enrollments)
    .innerJoin(batches, eq(batches.id, enrollments.batchId))
    .where(
      and(
        eq(enrollments.orgId, scope.orgId),
        eq(enrollments.status, 'active'),
        isNull(batches.archivedAt),
        inArray(
          enrollments.studentId,
          roster.map((r) => r.id),
        ),
      ),
    );
  const inBatch = new Set(enrolled.map((e) => e.studentId));
  return roster
    .filter((r) => !inBatch.has(r.id))
    .map((r) => ({ ...r, batches: [] }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function loadThresholds(userId: string, db: Db = getDb()): Promise<RiskThresholds> {
  const [row] = await db.select().from(insightSettings).where(eq(insightSettings.userId, userId)).limit(1);
  if (!row) return DEFAULT_THRESHOLDS;
  return {
    attendancePct: row.attendancePct,
    averagePct: row.averagePct,
    scoreDropPts: row.scoreDropPts,
    inactiveDays: row.inactiveDays,
    flagAt: row.flagAt,
  };
}

export interface WorkStats {
  assigned: number;
  done: number;
  missed: { assignmentId: string; title: string }[];
}

/** Assignment work per student: given, handed in (or graded), and missed (past due, never handed in). */
export async function workStats(
  scope: InsightScope,
  studentList: readonly MyStudent[],
  now: Date,
  db: Db = getDb(),
): Promise<Map<string, WorkStats>> {
  const out = new Map<string, WorkStats>(studentList.map((s) => [s.id, { assigned: 0, done: 0, missed: [] }]));
  if (!scope.features.has('assignments') || !studentList.length) return out;
  const list = await db
    .select({
      id: assignments.id,
      title: assignments.title,
      dueAt: assignments.dueAt,
      batchId: assignmentAudiences.batchId,
      studentId: assignmentAudiences.studentId,
    })
    .from(assignments)
    .innerJoin(assignmentAudiences, eq(assignmentAudiences.assignmentId, assignments.id))
    .where(
      and(
        eq(assignments.orgId, scope.orgId),
        eq(assignments.teacherId, scope.teacherId),
        inArray(assignments.status, ['published', 'closed']),
      ),
    );
  if (!list.length) return out;
  const subs = await db
    .select({
      assignmentId: submissions.assignmentId,
      studentId: submissions.studentId,
      status: submissions.status,
      extendedDueAt: submissions.extendedDueAt,
    })
    .from(submissions)
    .where(
      and(
        eq(submissions.orgId, scope.orgId),
        inArray(submissions.assignmentId, [...new Set(list.map((a) => a.id))]),
      ),
    );
  const subKey = (a: string, s: string) => `${a}:${s}`;
  const subMap = new Map(subs.map((s) => [subKey(s.assignmentId, s.studentId), s]));
  for (const student of studentList) {
    const batchIds = new Set(student.batches.map((b) => b.id));
    const mine = new Map<string, { title: string; dueAt: Date | null }>();
    for (const a of list) {
      if (a.studentId === student.id || (a.batchId && batchIds.has(a.batchId))) mine.set(a.id, a);
    }
    const stats = out.get(student.id);
    if (!stats) continue;
    for (const [id, a] of mine) {
      stats.assigned++;
      const s = subMap.get(subKey(id, student.id));
      const handedIn = s?.status === 'submitted' || s?.status === 'graded';
      if (handedIn) stats.done++;
      const due = s?.extendedDueAt ?? a.dueAt;
      if (!handedIn && due && due.getTime() < now.getTime()) stats.missed.push({ assignmentId: id, title: a.title });
    }
  }
  return out;
}

export interface MarkRow {
  studentId: string;
  pct: number;
  score: number;
  maxScore: number;
  at: Date;
  source: 'assignment' | 'quiz' | 'practice' | 'manual';
  title: string;
  topicIds: string[];
}

/** Marks from the grades ledger for this teacher's work (assignments when on, quizzes when on). */
export async function marks(scope: InsightScope, studentIds: readonly string[], db: Db = getDb()): Promise<MarkRow[]> {
  const sources: ('assignment' | 'quiz')[] = [];
  if (scope.features.has('assignments')) sources.push('assignment');
  if (scope.features.has('quizzes')) sources.push('quiz');
  if (!sources.length || !studentIds.length) return [];
  const rows = await db
    .select()
    .from(grades)
    .where(
      and(
        eq(grades.orgId, scope.orgId),
        eq(grades.teacherId, scope.teacherId),
        inArray(grades.source, sources),
        inArray(grades.studentId, [...studentIds]),
      ),
    );
  return rows
    .filter((r) => r.maxScore > 0)
    .map((r) => ({
      studentId: r.studentId,
      pct: Math.round((r.score / r.maxScore) * 100),
      score: r.score,
      maxScore: r.maxScore,
      at: r.gradedAt,
      source: r.source,
      title: r.title,
      topicIds: r.topicIds,
    }));
}

export interface AttendanceStats {
  attended: number;
  total: number;
}

/** Attendance in the teacher's recorded classes (excused absences are left out). Null map when attendance is off. */
export async function attendanceStats(
  scope: InsightScope,
  studentIds: readonly string[],
  db: Db = getDb(),
): Promise<Map<string, AttendanceStats> | null> {
  if (!scope.features.has('attendance')) return null;
  const out = new Map<string, AttendanceStats>();
  if (!studentIds.length) return out;
  const rows = await db
    .select({ studentId: attendance.studentId, status: attendance.status })
    .from(attendance)
    .innerJoin(classes, eq(classes.id, attendance.classId))
    .where(
      and(
        eq(attendance.orgId, scope.orgId),
        eq(classes.teacherId, scope.teacherId),
        inArray(attendance.studentId, [...studentIds]),
      ),
    );
  for (const r of rows) {
    if (r.status === 'excused') continue;
    const s = out.get(r.studentId) ?? { attended: 0, total: 0 };
    s.total++;
    if (r.status === 'present' || r.status === 'late') s.attended++;
    out.set(r.studentId, s);
  }
  return out;
}

/** Latest activity per student: a submission, a quiz attempt or a class attended. */
export async function lastActivity(
  scope: InsightScope,
  studentIds: readonly string[],
  db: Db = getDb(),
): Promise<Map<string, Date>> {
  const out = new Map<string, Date>();
  if (!studentIds.length) return out;
  const bump = (id: string, at: Date | null) => {
    if (!at) return;
    const cur = out.get(id);
    if (!cur || cur.getTime() < at.getTime()) out.set(id, at);
  };
  const ids = [...studentIds];
  const subRows = await db
    .select({ studentId: submissions.studentId, at: max(submissions.submittedAt) })
    .from(submissions)
    .where(and(eq(submissions.orgId, scope.orgId), inArray(submissions.studentId, ids)))
    .groupBy(submissions.studentId);
  subRows.forEach((r) => bump(r.studentId, r.at));
  const quizRows = await db
    .select({ studentId: quizAttempts.studentId, at: max(quizAttempts.startedAt) })
    .from(quizAttempts)
    .where(and(eq(quizAttempts.orgId, scope.orgId), inArray(quizAttempts.studentId, ids)))
    .groupBy(quizAttempts.studentId);
  quizRows.forEach((r) => bump(r.studentId, r.at));
  const attRows = await db
    .select({ studentId: attendance.studentId, at: max(classes.startsAt) })
    .from(attendance)
    .innerJoin(classes, eq(classes.id, attendance.classId))
    .where(
      and(
        eq(attendance.orgId, scope.orgId),
        inArray(attendance.studentId, ids),
        or(eq(attendance.status, 'present'), eq(attendance.status, 'late')),
      ),
    )
    .groupBy(attendance.studentId);
  attRows.forEach((r) => bump(r.studentId, r.at));
  return out;
}

/** Everything the risk rules need for each of the teacher's students. */
export async function riskInputs(scope: InsightScope, now = new Date(), db: Db = getDb()) {
  const list = await myStudents(scope, db);
  const ids = list.map((s) => s.id);
  const [work, markRows, att, active] = await Promise.all([
    workStats(scope, list, now, db),
    marks(scope, ids, db),
    attendanceStats(scope, ids, db),
    lastActivity(scope, ids, db),
  ]);
  return list.map((student) => {
    const input: RiskInput = {
      missed: work.get(student.id)?.missed ?? [],
      scores: markRows.filter((m) => m.studentId === student.id).map((m) => ({ pct: m.pct, at: m.at })),
      attendance: att ? (att.get(student.id) ?? { attended: 0, total: 0 }) : null,
      lastActiveAt: active.get(student.id) ?? null,
      joinedAt: student.joinedAt,
      now,
    };
    return { student, input, work: work.get(student.id) ?? { assigned: 0, done: 0, missed: [] }, marks: markRows.filter((m) => m.studentId === student.id) };
  });
}

/** Teachers (with workspace) who could have insights: anyone teaching a batch. Used by the nightly sweep. */
export async function teachingPairs(db: Db = getDb()) {
  return db
    .selectDistinct({ teacherId: batchTeachers.userId, orgId: batchTeachers.orgId })
    .from(batchTeachers)
    .innerJoin(users, eq(users.id, batchTeachers.userId))
    .where(isNull(users.disabledAt));
}
