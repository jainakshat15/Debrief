import 'server-only';
import { and, eq, isNull } from 'drizzle-orm';
import { contentItems } from '@/db/schema';
import {
  CONTENT_TYPE_META,
  createItem,
  getOwnedItem,
  listLibrary,
  shareItems,
  teacherBatches,
  type ContentItemRow,
} from '@/features/content_library';
import type { TeacherContext } from '@/lib/context';
import { getDb } from '@/lib/db';
import { AppError, validation } from '@/lib/errors';
import { isEnabled, requireFeature } from '@/lib/features';
import { errorForLog, logger } from '@/lib/logger';
import { track } from '@/lib/usage';
import { createPlanMaterialSchema } from '../schemas';
import type { PlanMaterial, PlanRow } from '../types';

/**
 * Pre-class material on plan rows (prototype "Attach PDF"): an item from the teacher's content library, picked or
 * uploaded. `content_library` is an optional integration of the planner: every function checks it and does nothing
 * (keeps stored links) when it is off. Students get the material through an ordinary content share made when the
 * row is scheduled, so the library's visibility rules apply unchanged.
 */

const busy = (item: Pick<ContentItemRow, 'generation'>) => {
  const state = item.generation?.state;
  return state !== undefined && state !== 'done';
};

/** Library items that can be attached (not archived, not still being written by the AI). Empty when the library is off. */
export async function planMaterialOptions(ctx: TeacherContext): Promise<PlanMaterial[] | null> {
  if (!isEnabled(ctx, 'content_library')) return null;
  const rows = await listLibrary(ctx);
  return rows
    .filter((r) => r.itemStatus !== 'archived' && !busy(r))
    .map((r) => ({
      id: r.id,
      title: r.title,
      typeLabel: CONTENT_TYPE_META[r.type].label,
      draft: r.itemStatus === 'draft',
    }));
}

/** Every attached id must be the teacher's own item in this workspace (checked on save). */
export async function assertPlanMaterial(ctx: TeacherContext, ids: readonly string[]) {
  for (const id of new Set(ids)) {
    try {
      const item = await getOwnedItem(ctx, id);
      if (busy(item))
        throw validation({
          materialItemId: [`“${item.title}” isn’t finished yet. Attach it when it’s ready.`],
        });
    } catch (error) {
      if (error instanceof AppError && (error.code === 'NOT_FOUND' || error.code === 'FEATURE_DISABLED')) {
        throw validation({ materialItemId: ['Pick material from your library.'] });
      }
      throw error;
    }
  }
}

/** Titles of attached items for the row chips (only the teacher's own; nothing when the library is off). */
export async function materialTitles(
  ctx: TeacherContext,
  ids: readonly string[],
): Promise<Record<string, PlanMaterial>> {
  if (!ids.length || !isEnabled(ctx, 'content_library')) return {};
  const out: Record<string, PlanMaterial> = {};
  for (const id of new Set(ids)) {
    try {
      const item = await getOwnedItem(ctx, id);
      out[id] = {
        id,
        title: item.title,
        typeLabel: CONTENT_TYPE_META[item.type].label,
        draft: item.status === 'draft',
      };
    } catch (error) {
      if (!(error instanceof AppError && error.code === 'NOT_FOUND')) throw error;
    }
  }
  return out;
}

/** "Attach file": the uploaded file (purpose `content`) becomes a draft library item the row points at. */
export async function createPlanMaterial(
  ctx: TeacherContext,
  raw: { fileId: string; title: string },
): Promise<PlanMaterial> {
  requireFeature(ctx, 'planner');
  requireFeature(ctx, 'content_library');
  const input = createPlanMaterialSchema.parse(raw);
  const { id } = await createItem(ctx, {
    title: input.title,
    status: 'draft',
    topicIds: [],
    fileId: input.fileId,
    body: { type: 'file', note: 'Pre-class material' },
  });
  await track(ctx, 'planner.material_uploaded');
  return { id, title: input.title, typeLabel: CONTENT_TYPE_META.file.label, draft: true };
}

/**
 * After a row became a class: shares its material with the row's batches and students as that class's content
 * (drafts are published by sharing) and links the item to the class when it isn't linked to one yet, so it shows on
 * the class page. Never throws — the class is already scheduled; a failure is logged and reported back.
 */
export async function shareRowMaterial(ctx: TeacherContext, row: PlanRow, classId: string): Promise<boolean> {
  if (!row.materialItemId || !isEnabled(ctx, 'content_library')) return false;
  try {
    const mine = await teacherBatches(ctx);
    const batchIds = row.batchIds.filter((b) => mine.some((m) => m.id === b));
    const known = new Set(mine.flatMap((b) => b.students.map((s) => s.id)));
    const studentIds = row.studentIds.filter((s) => known.has(s));
    if (!batchIds.length && !studentIds.length) return false;
    await shareItems(ctx, { itemIds: [row.materialItemId], batchIds, studentIds, classId });
    await getDb()
      .update(contentItems)
      .set({ classId })
      .where(
        and(
          eq(contentItems.orgId, ctx.orgId),
          eq(contentItems.ownerId, ctx.userId),
          eq(contentItems.id, row.materialItemId),
          isNull(contentItems.classId),
        ),
      );
    return true;
  } catch (error) {
    logger.warn(
      { err: errorForLog(error), classId, itemId: row.materialItemId },
      'planner: material not shared',
    );
    return false;
  }
}
