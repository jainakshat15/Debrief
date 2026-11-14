import 'server-only';
import {
  CONTENT_TYPE_META,
  getOwnedItem,
  listLibrary,
  loadStudentItems,
  shareItems,
  type ContentItemRow,
} from '@/features/content_library';
import type { StudentContext, TeacherContext } from '@/lib/context';
import { getDb, type Db, type Tx } from '@/lib/db';
import { AppError, validation } from '@/lib/errors';
import { isEnabled } from '@/lib/features';
import { logger } from '@/lib/logger';

/**
 * Study material on assignments: content items from the teacher's library (feature `content_library`, an optional
 * integration — every function checks it and does nothing / returns nothing when it is off). Students reach the
 * material through ordinary content shares, so the library's own visibility rules (open dates, revocation, the
 * teacher's student-side features) apply unchanged.
 */

export interface MaterialOption {
  id: string;
  title: string;
  type: ContentItemRow['type'];
  typeLabel: string;
  draft: boolean;
}

export interface MaterialLink {
  id: string;
  title: string;
  typeLabel: string;
  href: string;
}

const isBusy = (item: Pick<ContentItemRow, 'generation'>) => {
  const state = item.generation?.state;
  return state !== undefined && state !== 'done';
};

/** Library items the teacher can attach (finished AI drafts only), newest first. Empty when the library is off. */
export async function materialOptions(ctx: TeacherContext): Promise<MaterialOption[]> {
  if (!isEnabled(ctx, 'content_library')) return [];
  const rows = await listLibrary(ctx);
  return rows
    .filter((r) => r.itemStatus !== 'archived' && !isBusy(r))
    .map((r) => ({
      id: r.id,
      title: r.title,
      type: r.type,
      typeLabel: CONTENT_TYPE_META[r.type].label,
      draft: r.itemStatus === 'draft',
    }));
}

/** Every id must be an item the teacher owns in this workspace that is not still being written by the AI. */
export async function assertMaterialOwned(ctx: TeacherContext, itemIds: readonly string[], db: Db | Tx = getDb()) {
  for (const id of new Set(itemIds)) {
    let item: ContentItemRow;
    try {
      item = await getOwnedItem(ctx, id, db);
    } catch (error) {
      if (error instanceof AppError && (error.code === 'NOT_FOUND' || error.code === 'FEATURE_DISABLED')) {
        throw validation({ contentItemIds: ['Pick study material from your library'] });
      }
      throw error;
    }
    if (isBusy(item)) {
      throw validation({ contentItemIds: [`“${item.title}” isn’t finished yet. Attach it when it’s ready.`] });
    }
  }
}

/**
 * Shares material with the assignment's students (same batches / students, linked to its class). Drafts are
 * published by sharing. A failure here never undoes the assignment, which is already saved: it is logged and the
 * teacher can share the item from the library.
 */
export async function shareMaterial(
  ctx: TeacherContext,
  assignment: { id: string; title: string; classId: string | null },
  itemIds: readonly string[],
  audience: { batchIds: readonly string[]; studentIds: readonly string[] },
): Promise<boolean> {
  if (!isEnabled(ctx, 'content_library')) return false;
  if (!itemIds.length || audience.batchIds.length + audience.studentIds.length === 0) return false;
  try {
    await shareItems(ctx, {
      itemIds: [...new Set(itemIds)],
      batchIds: [...audience.batchIds],
      studentIds: [...audience.studentIds],
      classId: assignment.classId,
      message: `Study material for the assignment “${assignment.title}”`,
    });
    return true;
  } catch (error) {
    logger.warn({ err: error, assignmentId: assignment.id }, 'assignments: sharing study material failed');
    return false;
  }
}

function teacherHref(item: Pick<ContentItemRow, 'id' | 'type'>) {
  return item.type === 'quiz' ? `/teach/quizzes/${item.id}` : `/teach/library/${item.id}`;
}

/** Linked material for the teacher's assignment page (items deleted since are left out). */
export async function teacherMaterial(ctx: TeacherContext, itemIds: readonly string[]): Promise<MaterialLink[]> {
  if (!isEnabled(ctx, 'content_library') || !itemIds.length) return [];
  const out: MaterialLink[] = [];
  for (const id of itemIds) {
    try {
      const item = await getOwnedItem(ctx, id);
      out.push({ id, title: item.title, typeLabel: CONTENT_TYPE_META[item.type].label, href: teacherHref(item) });
    } catch (error) {
      if (error instanceof AppError && (error.code === 'NOT_FOUND' || error.code === 'FEATURE_DISABLED')) continue;
      throw error;
    }
  }
  return out;
}

/**
 * Linked material the student can open: only items shared with them and visible under the library's rules (the
 * teacher's `content_library` / `quizzes` student side, open dates, not revoked, ready).
 */
export async function studentMaterial(ctx: StudentContext, itemIds: readonly string[]): Promise<MaterialLink[]> {
  if (!itemIds.length) return [];
  const out: MaterialLink[] = [];
  for (const itemId of itemIds) {
    const [found] = await loadStudentItems(ctx, { itemId, kind: 'all' });
    if (!found) continue;
    const { item } = found;
    out.push({
      id: item.id,
      title: item.title,
      typeLabel: CONTENT_TYPE_META[item.type].label,
      href: item.type === 'quiz' ? `/learn/quizzes/${item.id}` : `/learn/content/${item.id}`,
    });
  }
  return out;
}
