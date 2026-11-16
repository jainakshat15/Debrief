import 'server-only';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import { batchTeachers, enrollments, students } from '@/db/schema';
import { audit } from '@/lib/audit';
import { getDb } from '@/lib/db';
import { notFound, validation } from '@/lib/errors';
import { enrollStudent, upsertRosterStudent } from '@/lib/tenancy';
import { removeFromBatch, requireBatch, type BatchScope } from './batches';
import { inviteToBatch, type InviteReport } from './invites';

/**
 * Roster work done from the Students page: add one student (optionally into several batches), add or remove many
 * students to/from a batch, and email a student their invite. Batches are checked with `requireBatch` (teachers of the
 * batch, or workspace owners/admins); students must be ones the teacher can manage (see `requireManagedStudents`).
 */

export interface AddStudentInput {
  name: string;
  email: string;
  phone?: string | null;
  batchIds: string[];
  sendInvite: boolean;
}

export interface AddStudentResult {
  studentId: string;
  /** The email invite went out (false when they already have an account, or no invite was asked for). */
  invited: boolean;
  alreadyJoined: boolean;
}

export async function addStudent(scope: BatchScope, input: AddStudentInput): Promise<AddStudentResult> {
  const batchIds = [...new Set(input.batchIds)];
  for (const id of batchIds) await requireBatch(scope, id);
  const { studentId } = await upsertRosterStudent({
    orgId: scope.orgId,
    name: input.name,
    email: input.email,
    phone: input.phone || null,
    addedVia: 'manual',
    addedById: scope.userId,
  });
  let report: InviteReport | null = null;
  for (const [i, batchId] of batchIds.entries()) {
    // One invite email is enough: accepting it links the account to the roster entry, so every batch reaches them.
    const r = await inviteToBatch(scope, batchId, [{ name: input.name, email: input.email }], {
      sendEmails: input.sendInvite && i === 0,
    });
    report ??= r;
  }
  await audit(
    { userId: scope.userId, orgId: scope.orgId },
    'roster.student_added',
    { type: 'student', id: studentId },
    { batchIds },
  );
  return {
    studentId,
    invited: (report?.invited.length ?? 0) > 0,
    alreadyJoined: (report?.alreadyJoined.length ?? 0) > 0,
  };
}

/**
 * The students a teacher may manage: in their workspace and either added by them, in a live batch they teach, or
 * anyone on the roster for owners/admins. Unknown or foreign ids are NOT_FOUND.
 */
export async function requireManagedStudents(scope: BatchScope, studentIds: readonly string[]) {
  const ids = [...new Set(studentIds)];
  if (!ids.length) return [];
  const db = getDb();
  const rows = await db
    .select({ id: students.id, name: students.name, email: students.email, addedById: students.addedById })
    .from(students)
    .where(and(eq(students.orgId, scope.orgId), inArray(students.id, ids), isNull(students.archivedAt)));
  if (rows.length !== ids.length) throw notFound('Student');
  if (scope.isOrgAdmin) return rows;
  const taught = await db
    .selectDistinct({ studentId: enrollments.studentId })
    .from(enrollments)
    .innerJoin(batchTeachers, eq(batchTeachers.batchId, enrollments.batchId))
    .where(
      and(
        eq(enrollments.orgId, scope.orgId),
        eq(enrollments.status, 'active'),
        eq(batchTeachers.userId, scope.userId),
        inArray(enrollments.studentId, ids),
      ),
    );
  const mine = new Set(taught.map((r) => r.studentId));
  for (const r of rows) if (!mine.has(r.id) && r.addedById !== scope.userId) throw notFound('Student');
  return rows;
}

/** Adds existing roster students to a batch (no emails; students with an account get it right away). */
export async function addStudentsToBatch(
  scope: BatchScope,
  batchId: string,
  studentIds: readonly string[],
): Promise<{ added: number }> {
  await requireBatch(scope, batchId);
  const rows = await requireManagedStudents(scope, studentIds);
  for (const r of rows) await enrollStudent({ batchId, studentId: r.id });
  await audit(
    { userId: scope.userId, orgId: scope.orgId },
    'batch.students_added',
    { type: 'batch', id: batchId },
    { studentIds: rows.map((r) => r.id) },
  );
  return { added: rows.length };
}

/** Removes students from a batch; students who aren't in it are skipped. Past work stays. */
export async function removeStudentsFromBatch(
  scope: BatchScope,
  batchId: string,
  studentIds: readonly string[],
): Promise<{ removed: number }> {
  await requireBatch(scope, batchId);
  const rows = await requireManagedStudents(scope, studentIds);
  const db = getDb();
  const active = await db
    .select({ studentId: enrollments.studentId })
    .from(enrollments)
    .where(
      and(
        eq(enrollments.orgId, scope.orgId),
        eq(enrollments.batchId, batchId),
        eq(enrollments.status, 'active'),
        inArray(
          enrollments.studentId,
          rows.map((r) => r.id),
        ),
      ),
    );
  for (const a of active) await removeFromBatch(scope, batchId, a.studentId);
  return { removed: active.length };
}

/** Emails a student an invite to the student portal (through the first batch of theirs the teacher manages). */
export async function inviteStudent(scope: BatchScope, studentId: string): Promise<{ email: string }> {
  const [student] = await requireManagedStudents(scope, [studentId]);
  if (!student) throw notFound('Student');
  const db = getDb();
  const batchRows = await db
    .select({ batchId: enrollments.batchId })
    .from(enrollments)
    .innerJoin(batchTeachers, eq(batchTeachers.batchId, enrollments.batchId))
    .where(
      and(
        eq(enrollments.orgId, scope.orgId),
        eq(enrollments.studentId, studentId),
        eq(enrollments.status, 'active'),
        scope.isOrgAdmin ? undefined : eq(batchTeachers.userId, scope.userId),
      ),
    );
  const batchId = batchRows[0]?.batchId;
  if (!batchId) throw validation({ studentId: ['Add them to a batch first, then invite them.'] });
  const report = await inviteToBatch(scope, batchId, [{ name: student.name, email: student.email }]);
  if (report.alreadyJoined.length) throw validation({ studentId: ['They already have access.'] });
  return { email: student.email };
}
