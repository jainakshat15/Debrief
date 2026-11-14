import 'server-only';
import { and, arrayContains, eq, inArray } from 'drizzle-orm';
import { assignments, students, submissions } from '@/db/schema';
import { getDb } from '@/lib/db';
import { isFeatureEnabledFor, studentFeaturesFor } from '@/lib/features';
import type { FileAccessRequest } from '@/lib/features/types';
import { assignedStudents } from './server/roster';

/**
 * Read access to files owned by `assignments` (beyond the uploader and workspace admins):
 * - teacher attachments (`assignment`): students the assignment is shared with (student side on);
 * - student work (`submission`): the teacher who set the assignment (feature on).
 */
export async function canReadFile(req: FileAccessRequest): Promise<boolean> {
  const { file, viewer } = req;
  if (!file.orgId) return false;
  const db = getDb();
  if (file.purpose === 'submission') {
    const rows = await db
      .select({ teacherId: assignments.teacherId })
      .from(submissions)
      .innerJoin(assignments, eq(assignments.id, submissions.assignmentId))
      .where(and(eq(submissions.orgId, file.orgId), arrayContains(submissions.fileIds, [file.id])));
    for (const r of rows) {
      if (r.teacherId !== viewer.userId) continue;
      if (await isFeatureEnabledFor({ teacherId: r.teacherId, orgId: file.orgId }, 'assignments')) return true;
    }
    return false;
  }
  if (file.purpose === 'assignment') {
    const roster = await db
      .select({ id: students.id })
      .from(students)
      .where(and(eq(students.orgId, file.orgId), eq(students.userId, viewer.userId)))
      .limit(1);
    const studentRow = roster[0];
    if (!studentRow) return false;
    const rows = await db
      .select({ id: assignments.id, teacherId: assignments.teacherId })
      .from(assignments)
      .where(
        and(
          eq(assignments.orgId, file.orgId),
          inArray(assignments.status, ['published', 'closed']),
          arrayContains(assignments.attachmentFileIds, [file.id]),
        ),
      );
    if (!rows.length) return false;
    // The student must be in the assignment's audience: reuse the student service visibility rules.
    for (const r of rows) {
      const audience = await assignedStudents(file.orgId, r.id, db);
      if (!audience.some((s) => s.id === studentRow.id)) continue;
      const { features } = await studentFeaturesFor({ teacherId: r.teacherId, orgId: file.orgId });
      if (features.has('assignments')) return true;
    }
  }
  return false;
}
