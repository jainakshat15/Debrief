import 'server-only';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import { batches, batchTeachers, enrollments, students } from '@/db/schema';
import type { TeacherContext } from '@/lib/context';
import { getDb, type Db } from '@/lib/db';

/**
 * Audiences (who a share reaches) and the batches a teacher can share with. Reads core tables directly, always scoped
 * by orgId.
 */

export interface ShareTarget {
  audienceKind: 'batch' | 'student';
  batchId: string | null;
  studentId: string | null;
}

/**
 * Roster ids reached by a set of share targets: active enrollments of the batches plus the named students
 * (archived roster rows are left out). Deduplicated.
 */
export async function resolveAudience(
  orgId: string,
  targets: readonly ShareTarget[],
  db: Db = getDb(),
): Promise<string[]> {
  const batchIds = [...new Set(targets.flatMap((t) => (t.batchId ? [t.batchId] : [])))];
  const direct = targets.flatMap((t) => (t.studentId ? [t.studentId] : []));
  const fromBatches = batchIds.length
    ? await db
        .select({ studentId: enrollments.studentId })
        .from(enrollments)
        .innerJoin(students, eq(students.id, enrollments.studentId))
        .where(
          and(
            eq(enrollments.orgId, orgId),
            inArray(enrollments.batchId, batchIds),
            eq(enrollments.status, 'active'),
            isNull(students.archivedAt),
          ),
        )
    : [];
  const directRows = direct.length
    ? await db
        .select({ studentId: students.id })
        .from(students)
        .where(and(eq(students.orgId, orgId), inArray(students.id, direct), isNull(students.archivedAt)))
    : [];
  return [...new Set([...fromBatches.map((r) => r.studentId), ...directRows.map((r) => r.studentId)])];
}

export interface TeacherBatch {
  id: string;
  name: string;
  students: { id: string; name: string; email: string; hasAccount: boolean }[];
}

/**
 * Batches the teacher may share with: the ones they teach in the active workspace (workspace owners/admins: every
 * batch in the workspace), with their active students.
 */
export async function teacherBatches(ctx: TeacherContext, db: Db = getDb()): Promise<TeacherBatch[]> {
  const rows = ctx.isOrgAdmin
    ? await db
        .select({ id: batches.id, name: batches.name })
        .from(batches)
        .where(and(eq(batches.orgId, ctx.orgId), isNull(batches.archivedAt)))
    : await db
        .select({ id: batches.id, name: batches.name })
        .from(batches)
        .innerJoin(batchTeachers, eq(batchTeachers.batchId, batches.id))
        .where(
          and(
            eq(batches.orgId, ctx.orgId),
            eq(batchTeachers.userId, ctx.userId),
            isNull(batches.archivedAt),
          ),
        );
  if (rows.length === 0) return [];
  const members = await db
    .select({
      batchId: enrollments.batchId,
      id: students.id,
      name: students.name,
      email: students.email,
      userId: students.userId,
    })
    .from(enrollments)
    .innerJoin(students, eq(students.id, enrollments.studentId))
    .where(
      and(
        eq(enrollments.orgId, ctx.orgId),
        inArray(
          enrollments.batchId,
          rows.map((r) => r.id),
        ),
        eq(enrollments.status, 'active'),
        isNull(students.archivedAt),
      ),
    );
  return rows
    .map((b) => ({
      id: b.id,
      name: b.name,
      students: members
        .filter((m) => m.batchId === b.id)
        .map((m) => ({ id: m.id, name: m.name, email: m.email, hasAccount: m.userId !== null }))
        .sort((a, c) => a.name.localeCompare(c.name)),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}
