import 'server-only';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import { classBatches, classes, enrollments, recordings, students } from '@/db/schema';
import { getDb } from '@/lib/db';
import { studentFeaturesFor } from '@/lib/features/engine';
import type { FileAccessRequest } from '@/lib/features/types';
import { isRecordingSharedWith } from './server/queries';

/**
 * Students may stream an uploaded class recording once it is shared with one of their batches
 * (the uploader and workspace admins are already allowed by the platform).
 */
export async function canReadFile(req: FileAccessRequest): Promise<boolean> {
  if (req.file.purpose !== 'recording' || !req.file.orgId) return false;
  const db = getDb();
  const [rec] = await db
    .select({ classId: recordings.classId })
    .from(recordings)
    .where(and(eq(recordings.mediaFileId, req.file.id), eq(recordings.orgId, req.file.orgId)))
    .limit(1);
  if (!rec) return false;
  const [cls] = await db.select().from(classes).where(eq(classes.id, rec.classId)).limit(1);
  if (!cls) return false;
  const [roster] = await db
    .select({ id: students.id })
    .from(students)
    .where(and(eq(students.orgId, cls.orgId), eq(students.userId, req.viewer.userId), isNull(students.archivedAt)))
    .limit(1);
  if (!roster) return false;
  const batchRows = await db.select({ batchId: classBatches.batchId }).from(classBatches).where(eq(classBatches.classId, cls.id));
  const batchIds = batchRows.map((b) => b.batchId);
  if (batchIds.length === 0) return false;
  const mine = await db
    .select({ batchId: enrollments.batchId })
    .from(enrollments)
    .where(and(eq(enrollments.studentId, roster.id), eq(enrollments.status, 'active'), inArray(enrollments.batchId, batchIds)));
  if (mine.length === 0) return false;
  const { features } = await studentFeaturesFor({ teacherId: cls.teacherId, orgId: cls.orgId });
  if (!features.has('recording')) return false;
  return isRecordingSharedWith(
    cls,
    mine.map((m) => m.batchId),
  );
}
