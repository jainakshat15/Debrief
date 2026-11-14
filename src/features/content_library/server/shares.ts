import 'server-only';
import { and, eq, inArray, isNotNull, isNull } from 'drizzle-orm';
import { contentItems, contentShares, students } from '@/db/schema';
import type { TeacherContext } from '@/lib/context';
import { getDb, withTransaction } from '@/lib/db';
import { conflict, notFound, validation } from '@/lib/errors';
import { logger } from '@/lib/logger';
import { notify } from '@/lib/notifications';
import { track } from '@/lib/usage';
import type { ShareInput } from '../schemas';
import { shareSchema } from '../schemas';
import { resolveAudience, teacherBatches } from './audience';
import { getOwnedItem } from './items';

/**
 * Sharing: one content_shares row per (item, batch) or (item, student), with optional open and close dates.
 * Sharing a draft publishes it (status → ready). Re-sharing with the same target updates the dates instead of
 * duplicating the row.
 */
export async function shareItems(
  ctx: TeacherContext,
  raw: ShareInput,
): Promise<{ shares: number; students: number }> {
  const input = shareSchema.parse(raw);
  const allowed = await teacherBatches(ctx);
  const allowedBatchIds = new Set(allowed.map((b) => b.id));
  const allowedStudentIds = new Set(allowed.flatMap((b) => b.students.map((s) => s.id)));
  const badBatch = input.batchIds.find((id) => !allowedBatchIds.has(id));
  if (badBatch) throw validation({ batchIds: ['Pick one of your batches'] });
  const badStudent = input.studentIds.find((id) => !allowedStudentIds.has(id));
  if (badStudent) throw validation({ studentIds: ['Pick students from your batches'] });

  const result = await withTransaction(async (tx) => {
    let count = 0;
    const items = [];
    for (const itemId of input.itemIds) {
      const item = await getOwnedItem(ctx, itemId, tx);
      if (item.generation?.state === 'queued' || item.generation?.state === 'running') {
        throw conflict(`"${item.title}" is still being written by the AI. Share it when it's ready.`);
      }
      items.push(item);
      if (item.status === 'draft') {
        await tx
          .update(contentItems)
          .set({ status: 'ready' })
          .where(and(eq(contentItems.orgId, ctx.orgId), eq(contentItems.id, item.id)));
      }
      const targets = [
        ...input.batchIds.map((batchId) => ({ audienceKind: 'batch' as const, batchId, studentId: null })),
        ...input.studentIds.map((studentId) => ({ audienceKind: 'student' as const, batchId: null, studentId })),
      ];
      for (const t of targets) {
        const [existing] = await tx
          .select({ id: contentShares.id })
          .from(contentShares)
          .where(
            and(
              eq(contentShares.orgId, ctx.orgId),
              eq(contentShares.contentItemId, item.id),
              isNull(contentShares.revokedAt),
              t.batchId ? eq(contentShares.batchId, t.batchId) : eq(contentShares.studentId, t.studentId ?? ''),
            ),
          )
          .limit(1);
        const values = {
          opensAt: input.opensAt ?? null,
          dueAt: input.dueAt ?? null,
          message: input.message ?? null,
          classId: input.classId ?? item.classId ?? null,
        };
        if (existing) {
          await tx.update(contentShares).set(values).where(eq(contentShares.id, existing.id));
        } else {
          await tx.insert(contentShares).values({
            orgId: ctx.orgId,
            contentItemId: item.id,
            audienceKind: t.audienceKind,
            batchId: t.batchId,
            studentId: t.studentId,
            sharedById: ctx.userId,
            ...values,
          });
        }
        count += 1;
      }
    }
    return { count, items };
  });

  const audience = await resolveAudience(ctx.orgId, [
    ...input.batchIds.map((batchId) => ({ audienceKind: 'batch' as const, batchId, studentId: null })),
    ...input.studentIds.map((studentId) => ({ audienceKind: 'student' as const, batchId: null, studentId })),
  ]);
  const userRows = audience.length
    ? await getDb()
        .select({ userId: students.userId })
        .from(students)
        .where(and(eq(students.orgId, ctx.orgId), inArray(students.id, audience), isNotNull(students.userId)))
    : [];
  const userIds = userRows.flatMap((r) => (r.userId ? [r.userId] : []));
  for (const item of result.items) {
    const isQuiz = item.type === 'quiz';
    try {
      await notify({
        feature: isQuiz ? 'quizzes' : 'content_library',
        type: isQuiz ? 'quizzes.shared' : 'content_library.shared',
        orgId: ctx.orgId,
        teacherId: ctx.userId,
        audience: 'student',
        userIds,
        title: isQuiz ? `New quiz: ${item.title}` : `New from ${ctx.viewer.name}: ${item.title}`,
        body: input.message ?? undefined,
        href: isQuiz ? `/learn/quizzes/${item.id}` : `/learn/content/${item.id}`,
        email: true,
      });
    } catch (error) {
      logger.warn({ err: error, itemId: item.id }, 'content_library: share notification failed');
    }
  }
  await track(ctx, 'content_library.shared', { items: input.itemIds.length, targets: result.count });
  return { shares: result.count, students: audience.length };
}

/** Stops sharing (students lose access straight away; their progress and marks are kept). */
export async function unshare(ctx: TeacherContext, shareId: string): Promise<{ itemId: string }> {
  const db = getDb();
  const [share] = await db
    .select({ id: contentShares.id, itemId: contentShares.contentItemId })
    .from(contentShares)
    .where(and(eq(contentShares.orgId, ctx.orgId), eq(contentShares.id, shareId), isNull(contentShares.revokedAt)))
    .limit(1);
  if (!share) throw notFound('Share');
  await getOwnedItem(ctx, share.itemId, db);
  await db.update(contentShares).set({ revokedAt: new Date() }).where(eq(contentShares.id, share.id));
  await track(ctx, 'content_library.unshared');
  return { itemId: share.itemId };
}
