import 'server-only';
import { and, eq, inArray, isNull, or } from 'drizzle-orm';
import { assignmentAudiences, batches, batchTeachers, enrollments, students } from '@/db/schema';
import type { TeacherContext } from '@/lib/context';
import { getDb, type Db } from '@/lib/db';
import { notFound } from '@/lib/errors';

/**
 * Who a teacher teaches and who an assignment is for. Reads the core roster tables directly (always by orgId).
 * A teacher works with the batches they teach (batch_teachers) in the active workspace; workspace owners/admins
 * see every batch of the workspace.
 */

export interface RosterStudent {
  id: string;
  name: string;
  email: string;
  userId: string | null;
  joinedAt: Date;
}

export async function taughtBatches(ctx: TeacherContext, db: Db = getDb()) {
  const base = and(eq(batches.orgId, ctx.orgId), isNull(batches.archivedAt));
  if (ctx.isOrgAdmin) {
    return db
      .select({ id: batches.id, name: batches.name, kind: batches.kind, color: batches.color })
      .from(batches)
      .where(base)
      .orderBy(batches.name);
  }
  return db
    .select({ id: batches.id, name: batches.name, kind: batches.kind, color: batches.color })
    .from(batches)
    .innerJoin(batchTeachers, eq(batchTeachers.batchId, batches.id))
    .where(and(base, eq(batchTeachers.userId, ctx.userId)))
    .orderBy(batches.name);
}

/** Students (active enrollments, not archived) of the given batches in the workspace. */
export async function studentsOfBatches(
  orgId: string,
  batchIds: readonly string[],
  db: Db = getDb(),
): Promise<(RosterStudent & { batchId: string })[]> {
  if (!batchIds.length) return [];
  return db
    .select({
      id: students.id,
      name: students.name,
      email: students.email,
      userId: students.userId,
      joinedAt: students.createdAt,
      batchId: enrollments.batchId,
    })
    .from(enrollments)
    .innerJoin(students, eq(students.id, enrollments.studentId))
    .where(
      and(
        eq(enrollments.orgId, orgId),
        inArray(enrollments.batchId, [...batchIds]),
        eq(enrollments.status, 'active'),
        isNull(students.archivedAt),
      ),
    );
}

/** Throws NOT_FOUND unless every batch is one the teacher teaches. */
export async function assertBatchesTaught(ctx: TeacherContext, batchIds: readonly string[], db: Db = getDb()) {
  if (!batchIds.length) return;
  const mine = new Set((await taughtBatches(ctx, db)).map((b) => b.id));
  if (batchIds.some((id) => !mine.has(id))) throw notFound('Batch');
}

/** Throws NOT_FOUND unless every student is in one of the teacher's batches. */
export async function assertStudentsTaught(ctx: TeacherContext, studentIds: readonly string[], db: Db = getDb()) {
  if (!studentIds.length) return;
  const batchIds = (await taughtBatches(ctx, db)).map((b) => b.id);
  const mine = new Set((await studentsOfBatches(ctx.orgId, batchIds, db)).map((s) => s.id));
  if (studentIds.some((id) => !mine.has(id))) throw notFound('Student');
}

/** Everyone an assignment is for: members of its audience batches plus individually picked students. */
export async function assignedStudents(
  orgId: string,
  assignmentId: string,
  db: Db = getDb(),
): Promise<RosterStudent[]> {
  const audience = await db
    .select({ batchId: assignmentAudiences.batchId, studentId: assignmentAudiences.studentId })
    .from(assignmentAudiences)
    .where(and(eq(assignmentAudiences.orgId, orgId), eq(assignmentAudiences.assignmentId, assignmentId)));
  const batchIds = audience.flatMap((a) => (a.batchId ? [a.batchId] : []));
  const directIds = audience.flatMap((a) => (a.studentId ? [a.studentId] : []));
  const out = new Map<string, RosterStudent>();
  for (const s of await studentsOfBatches(orgId, batchIds, db)) {
    out.set(s.id, { id: s.id, name: s.name, email: s.email, userId: s.userId, joinedAt: s.joinedAt });
  }
  if (directIds.length) {
    const rows = await db
      .select({
        id: students.id,
        name: students.name,
        email: students.email,
        userId: students.userId,
        joinedAt: students.createdAt,
      })
      .from(students)
      .where(and(eq(students.orgId, orgId), inArray(students.id, directIds), isNull(students.archivedAt)));
    for (const r of rows) out.set(r.id, r);
  }
  return [...out.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** Assignment ids (in one workspace) whose audience includes a student via one of their batches or directly. */
export function audienceMatches(studentId: string, batchIds: readonly string[]) {
  return batchIds.length
    ? or(eq(assignmentAudiences.studentId, studentId), inArray(assignmentAudiences.batchId, [...batchIds]))
    : eq(assignmentAudiences.studentId, studentId);
}
