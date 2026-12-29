import 'server-only';
import { and, eq } from 'drizzle-orm';
import { classes, recordings } from '@/db/schema';
import { getDb } from '@/lib/db';
import type { FileAccessRequest } from '@/lib/features/types';
import { studentMayWatch } from './server/media';

/**
 * Students may stream an uploaded class recording once it is shared with one of their batches
 * (the uploader and workspace admins are already allowed by the platform).
 */
export async function canReadFile(req: FileAccessRequest): Promise<boolean> {
  if (req.file.purpose !== 'recording' || !req.file.orgId) return false;
  const [row] = await getDb()
    .select({ cls: classes })
    .from(recordings)
    .innerJoin(classes, eq(classes.id, recordings.classId))
    .where(and(eq(recordings.mediaFileId, req.file.id), eq(recordings.orgId, req.file.orgId)))
    .limit(1);
  return row ? studentMayWatch(row.cls, req.viewer.userId) : false;
}
