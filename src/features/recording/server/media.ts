import 'server-only';
import { and, eq, inArray, isNull, ne } from 'drizzle-orm';
import { classBatches, classes, enrollments, recordings, students } from '@/db/schema';
import { getTeacherContextFor, type Viewer } from '@/lib/context';
import { getDb } from '@/lib/db';
import { readRange } from '@/lib/drive';
import { isAppError, notFound } from '@/lib/errors';
import { isEnabled, studentFeaturesFor } from '@/lib/features/engine';
import type { ClassRow } from './classes';
import { loadTeacherClass } from './classes';
import { withDrive } from './drive';
import { isRecordingSharedWith } from './queries';

/** One response carries at most this much video; the browser asks for the next part itself. */
export const MEDIA_CHUNK_BYTES = 4 * 1024 * 1024;

/** An active student of one of the class's batches, with recording on for them, once the class is shared. */
export async function studentMayWatch(cls: ClassRow, userId: string): Promise<boolean> {
  const db = getDb();
  const [roster] = await db
    .select({ id: students.id })
    .from(students)
    .where(and(eq(students.orgId, cls.orgId), eq(students.userId, userId), isNull(students.archivedAt)))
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

async function teacherMayWatch(cls: ClassRow, viewer: Viewer): Promise<boolean> {
  if (!viewer.memberships.some((m) => m.orgId === cls.orgId)) return false;
  try {
    const ctx = await getTeacherContextFor(cls.orgId);
    if (!isEnabled(ctx, 'recording')) return false;
    await loadTeacherClass(ctx, cls.id);
    return true;
  } catch (error) {
    if (isAppError(error) && (error.code === 'NOT_FOUND' || error.code === 'FORBIDDEN')) return false;
    throw error;
  }
}

/** `bytes=…` → inclusive positions within the file, or null when it can't be satisfied. */
export function parseRange(header: string | null, size: number): { start: number; end: number } | null {
  const m = /^bytes=(\d*)-(\d*)$/.exec(header?.trim() ?? '');
  if (!m || (!m[1] && !m[2])) return { start: 0, end: size - 1 };
  const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
  const end = m[1] && m[2] ? Math.min(size - 1, Number(m[2])) : size - 1;
  return start <= end && start < size ? { start, end } : null;
}

/** Streams a class recorder video from the teacher's Drive to someone allowed to watch it, one part at a time. */
export async function recordingMedia(viewer: Viewer, recordingId: string, request: Request): Promise<Response> {
  const [row] = await getDb()
    .select({ rec: recordings, cls: classes })
    .from(recordings)
    .innerJoin(classes, eq(classes.id, recordings.classId))
    .where(and(eq(recordings.id, recordingId), ne(recordings.status, 'deleted')))
    .limit(1);
  const { driveFileId, driveOwnerId, driveSizeBytes, driveMimeType } = row?.rec ?? {};
  if (!row || !driveFileId || !driveOwnerId || !driveSizeBytes) throw notFound('Recording');
  if (!(await teacherMayWatch(row.cls, viewer)) && !(await studentMayWatch(row.cls, viewer.userId))) throw notFound('Recording');

  const header = request.headers.get('range');
  const range = parseRange(header, driveSizeBytes);
  if (!range) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${driveSizeBytes}` } });
  const end = header ? Math.min(range.end, range.start + MEDIA_CHUNK_BYTES - 1) : range.end;
  const upstream = await withDrive(driveOwnerId, (token) => readRange(token, driveFileId, range.start, end, request.signal));
  return new Response(upstream.body, {
    status: header ? 206 : 200,
    headers: {
      'content-type': driveMimeType ?? 'video/webm',
      'content-length': String(end - range.start + 1),
      'accept-ranges': 'bytes',
      'cache-control': 'private, max-age=3600',
      ...(header ? { 'content-range': `bytes ${range.start}-${end}/${driveSizeBytes}` } : {}),
    },
  });
}
