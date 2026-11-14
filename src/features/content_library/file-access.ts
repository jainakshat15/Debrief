import 'server-only';
import { and, eq, inArray, isNull, lte, or, type SQL } from 'drizzle-orm';
import { contentItems, contentShares, enrollments, students } from '@/db/schema';
import { getDb } from '@/lib/db';
import { studentFeaturesFor } from '@/lib/features';
import type { FileAccessRequest } from '@/lib/features/types';

/**
 * `/api/files/[id]` grant for content files: a student may download a file attached to a ready content item that is
 * shared with them (directly or through an active batch enrollment), already open and not revoked, when the item's
 * teacher has the content library's student side on. Owners and workspace admins are allowed by the platform already.
 */
export async function canReadFile(req: FileAccessRequest): Promise<boolean> {
  const { file, viewer } = req;
  if (!file.orgId) return false;
  const db = getDb();
  const items = await db
    .select({ id: contentItems.id, ownerId: contentItems.ownerId })
    .from(contentItems)
    .where(
      and(
        eq(contentItems.orgId, file.orgId),
        eq(contentItems.fileId, file.id),
        eq(contentItems.status, 'ready'),
      ),
    );
  if (items.length === 0) return false;

  const roster = await db
    .select({ id: students.id })
    .from(students)
    .where(
      and(eq(students.orgId, file.orgId), eq(students.userId, viewer.userId), isNull(students.archivedAt)),
    );
  const studentIds = roster.map((r) => r.id);
  if (studentIds.length === 0) return false;
  const batchRows = await db
    .select({ batchId: enrollments.batchId })
    .from(enrollments)
    .where(
      and(
        eq(enrollments.orgId, file.orgId),
        inArray(enrollments.studentId, studentIds),
        eq(enrollments.status, 'active'),
      ),
    );
  const audience: SQL[] = [inArray(contentShares.studentId, studentIds)];
  if (batchRows.length) {
    audience.push(
      inArray(
        contentShares.batchId,
        batchRows.map((b) => b.batchId),
      ),
    );
  }
  const shared = await db
    .select({ itemId: contentShares.contentItemId })
    .from(contentShares)
    .where(
      and(
        eq(contentShares.orgId, file.orgId),
        inArray(
          contentShares.contentItemId,
          items.map((i) => i.id),
        ),
        isNull(contentShares.revokedAt),
        or(isNull(contentShares.opensAt), lte(contentShares.opensAt, new Date())),
        or(...audience),
      ),
    );
  for (const s of shared) {
    const item = items.find((i) => i.id === s.itemId);
    if (!item) continue;
    const { features } = await studentFeaturesFor({ teacherId: item.ownerId, orgId: file.orgId });
    if (features.has('content_library')) return true;
  }
  return false;
}
