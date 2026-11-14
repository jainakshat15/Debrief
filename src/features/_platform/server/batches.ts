import 'server-only';
import { and, asc, count, eq, inArray, isNull, sql } from 'drizzle-orm';
import { batches, batchTeachers, enrollments, students, users } from '@/db/schema';
import { audit } from '@/lib/audit';
import type { TeacherContext } from '@/lib/context';
import { getDb, inOrg, withTransaction } from '@/lib/db';
import { notFound, validation } from '@/lib/errors';
import { track } from '@/lib/usage';
import { createBatch } from '@/lib/tenancy';
import type { z } from 'zod';
import type { batchSchema } from '../schemas';

/** Who may act on a batch: its teachers, or workspace owners/admins. */
export type BatchScope = Pick<TeacherContext, 'userId' | 'orgId' | 'isOrgAdmin'>;

export interface BatchSummary {
  id: string;
  name: string;
  kind: 'cohort' | 'group';
  color: string;
  description: string | null;
  expectedSize: number | null;
  studentCount: number;
  joinedCount: number;
  archived: boolean;
  createdAt: Date;
  teachers: { userId: string; name: string; role: string }[];
  isMine: boolean;
}

export async function listBatches(
  scope: BatchScope,
  options: { includeArchived?: boolean } = {},
): Promise<BatchSummary[]> {
  const db = getDb();
  const rows = await db
    .select()
    .from(batches)
    .where(inOrg(batches, scope.orgId, options.includeArchived ? undefined : isNull(batches.archivedAt)))
    .orderBy(asc(batches.name));
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const [teacherRows, countRows] = await Promise.all([
    db
      .select({
        batchId: batchTeachers.batchId,
        userId: batchTeachers.userId,
        role: batchTeachers.role,
        name: users.name,
      })
      .from(batchTeachers)
      .innerJoin(users, eq(users.id, batchTeachers.userId))
      .where(and(eq(batchTeachers.orgId, scope.orgId), inArray(batchTeachers.batchId, ids))),
    db
      .select({
        batchId: enrollments.batchId,
        total: count(),
        joined: sql<number>`count(${students.userId})`.mapWith(Number),
      })
      .from(enrollments)
      .innerJoin(students, eq(students.id, enrollments.studentId))
      .where(
        and(
          eq(enrollments.orgId, scope.orgId),
          inArray(enrollments.batchId, ids),
          eq(enrollments.status, 'active'),
          isNull(students.archivedAt),
        ),
      )
      .groupBy(enrollments.batchId),
  ]);
  return rows
    .map((b) => {
      const teachers = teacherRows.filter((t) => t.batchId === b.id);
      const c = countRows.find((x) => x.batchId === b.id);
      return {
        id: b.id,
        name: b.name,
        kind: b.kind,
        color: b.color,
        description: b.description,
        expectedSize: b.expectedSize,
        studentCount: c?.total ?? 0,
        joinedCount: c?.joined ?? 0,
        archived: b.archivedAt !== null,
        createdAt: b.createdAt,
        teachers: teachers.map((t) => ({ userId: t.userId, name: t.name, role: t.role })),
        isMine: teachers.some((t) => t.userId === scope.userId),
      };
    })
    .filter((b) => b.isMine || scope.isOrgAdmin);
}

/** Loads a batch the caller may manage, or throws NOT_FOUND. */
export async function requireBatch(scope: BatchScope, batchId: string) {
  const db = getDb();
  const [batch] = await db
    .select()
    .from(batches)
    .where(inOrg(batches, scope.orgId, eq(batches.id, batchId)))
    .limit(1);
  if (!batch) throw notFound('Batch');
  if (!scope.isOrgAdmin) {
    const [mine] = await db
      .select({ userId: batchTeachers.userId })
      .from(batchTeachers)
      .where(and(eq(batchTeachers.batchId, batchId), eq(batchTeachers.userId, scope.userId)))
      .limit(1);
    if (!mine) throw notFound('Batch');
  }
  return batch;
}

export async function getBatchSummary(scope: BatchScope, batchId: string): Promise<BatchSummary> {
  await requireBatch(scope, batchId);
  const all = await listBatches({ ...scope, isOrgAdmin: true }, { includeArchived: true });
  const found = all.find((b) => b.id === batchId);
  if (!found) throw notFound('Batch');
  return found;
}

export async function createTeacherBatch(
  scope: BatchScope & { requestId?: string },
  input: z.output<typeof batchSchema>,
): Promise<{ batchId: string }> {
  const { batchId } = await createBatch({
    orgId: scope.orgId,
    name: input.name,
    teacherId: scope.userId,
    kind: input.kind,
    expectedSize: input.expectedSize ?? null,
    color: input.color,
  });
  if (input.description) {
    await getDb().update(batches).set({ description: input.description }).where(eq(batches.id, batchId));
  }
  await audit({ userId: scope.userId, orgId: scope.orgId, requestId: scope.requestId }, 'batch.created', {
    type: 'batch',
    id: batchId,
  });
  await track({ kind: 'teacher', userId: scope.userId, orgId: scope.orgId }, '_platform.batch_created', {
    kind: input.kind,
  });
  return { batchId };
}

export async function updateBatch(
  scope: BatchScope,
  batchId: string,
  input: z.output<typeof batchSchema>,
): Promise<void> {
  const batch = await requireBatch(scope, batchId);
  const db = getDb();
  if (input.name !== batch.name) {
    const [dupe] = await db
      .select({ id: batches.id })
      .from(batches)
      .where(inOrg(batches, scope.orgId, eq(batches.name, input.name)))
      .limit(1);
    if (dupe) throw validation({ name: ['A batch with this name already exists'] });
  }
  await db
    .update(batches)
    .set({
      name: input.name,
      kind: input.kind,
      expectedSize: input.expectedSize ?? null,
      description: input.description ?? null,
      color: input.color,
    })
    .where(eq(batches.id, batchId));
  await audit({ userId: scope.userId, orgId: scope.orgId }, 'batch.updated', { type: 'batch', id: batchId });
}

export async function setBatchArchived(scope: BatchScope, batchId: string, archived: boolean): Promise<void> {
  await requireBatch(scope, batchId);
  await getDb()
    .update(batches)
    .set({ archivedAt: archived ? new Date() : null })
    .where(eq(batches.id, batchId));
  await audit({ userId: scope.userId, orgId: scope.orgId }, archived ? 'batch.archived' : 'batch.restored', {
    type: 'batch',
    id: batchId,
  });
}

export interface RosterEntry {
  studentId: string;
  name: string;
  email: string;
  hasAccount: boolean;
  status: 'joined' | 'invited' | 'added';
  addedVia: string;
  enrolledAt: Date;
  joinedAt: Date | null;
  invitedAt: Date | null;
}

export async function listRoster(scope: BatchScope, batchId: string): Promise<RosterEntry[]> {
  await requireBatch(scope, batchId);
  const rows = await getDb()
    .select({
      studentId: students.id,
      name: students.name,
      email: students.email,
      userId: students.userId,
      addedVia: students.addedVia,
      invitedAt: students.invitedAt,
      joinedAt: students.joinedAt,
      enrolledAt: enrollments.joinedAt,
    })
    .from(enrollments)
    .innerJoin(students, eq(students.id, enrollments.studentId))
    .where(
      and(
        eq(enrollments.orgId, scope.orgId),
        eq(enrollments.batchId, batchId),
        eq(enrollments.status, 'active'),
        isNull(students.archivedAt),
      ),
    )
    .orderBy(asc(students.name));
  return rows.map((r) => ({
    studentId: r.studentId,
    name: r.name,
    email: r.email,
    hasAccount: r.userId !== null,
    status: r.userId ? 'joined' : r.invitedAt ? 'invited' : 'added',
    addedVia: r.addedVia,
    enrolledAt: r.enrolledAt,
    joinedAt: r.joinedAt,
    invitedAt: r.invitedAt,
  }));
}

/** Removes a student from one batch. Their roster entry and all their past work stay. */
export async function removeFromBatch(scope: BatchScope, batchId: string, studentId: string): Promise<void> {
  await requireBatch(scope, batchId);
  await withTransaction(async (tx) => {
    const rows = await tx
      .update(enrollments)
      .set({ status: 'removed', removedAt: new Date() })
      .where(
        and(
          eq(enrollments.orgId, scope.orgId),
          eq(enrollments.batchId, batchId),
          eq(enrollments.studentId, studentId),
          eq(enrollments.status, 'active'),
        ),
      )
      .returning({ studentId: enrollments.studentId });
    if (!rows.length) throw notFound('Student');
    await audit(
      { userId: scope.userId, orgId: scope.orgId },
      'batch.student_removed',
      { type: 'batch', id: batchId },
      {
        studentId,
      },
      { db: tx },
    );
  });
}
