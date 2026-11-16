import 'server-only';
import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import {
  batchTeachers,
  enrollments,
  memberships,
  notificationDismissals,
  notificationPreferences,
  notifications,
  students,
} from '@/db/schema';
import { getDb, type Db } from '@/lib/db';
import { isFeatureEnabledFor, studentFeaturesFor } from '@/lib/features/engine';
import { isFeatureKey } from '@/lib/features/keys';
import {
  actionLabelOf,
  categoryOf,
  notificationTypeInfo,
  type NotificationCategory,
  type NotificationTone,
} from '../catalog';
import { resolveDelivery } from './preferences';

export interface InboxItem {
  id: string;
  type: string;
  feature: string;
  category: NotificationCategory;
  title: string;
  body: string | null;
  href: string | null;
  actionLabel: string;
  /** Optional second action ("Open calendar"). */
  secondary: { label: string; href: string } | null;
  icon: string;
  tone: NotificationTone;
  createdAt: string;
  read: boolean;
}

export type InboxFilter = 'all' | 'unread' | NotificationCategory;

interface Row {
  id: string;
  orgId: string | null;
  feature: string;
  type: string;
  title: string;
  body: string | null;
  href: string | null;
  data: Record<string, unknown> | null;
  readAt: Date | null;
  createdAt: Date;
}

/** How many recent rows the bell and page consider (older ones are only reachable by scrolling the page). */
const WINDOW = 300;

/**
 * Decides whether a stored notification may still be shown: its feature (and `notifications`) must be on for the
 * owning teacher — the teacher themself, or (for students) the teacher recorded on the notification, falling back to
 * any of the student's teachers in that workspace. A notification of a feature that is now off is hidden.
 */
export function createVisibilityCheck(userId: string, db: Db = getDb()) {
  const memo = new Map<string, Promise<boolean>>();
  const teacherOrgs = db
    .select({ orgId: memberships.orgId })
    .from(memberships)
    .where(and(eq(memberships.userId, userId), eq(memberships.role, 'teacher'), eq(memberships.status, 'active')))
    .then((rows) => new Set(rows.map((r) => r.orgId)));

  const teachersOfStudentIn = async (orgId: string): Promise<string[]> => {
    const rows = await db
      .selectDistinct({ teacherId: batchTeachers.userId })
      .from(students)
      .innerJoin(enrollments, and(eq(enrollments.studentId, students.id), eq(enrollments.status, 'active')))
      .innerJoin(batchTeachers, eq(batchTeachers.batchId, enrollments.batchId))
      .where(and(eq(students.userId, userId), eq(students.orgId, orgId)));
    return rows.map((r) => r.teacherId);
  };

  const check = async (row: Pick<Row, 'orgId' | 'feature' | 'data'>): Promise<boolean> => {
    if (!isFeatureKey(row.feature) || !row.orgId) return true;
    const feature = row.feature;
    const orgId = row.orgId;
    const data = row.data ?? {};
    const teacherId = typeof data.teacherId === 'string' ? data.teacherId : null;
    const audience =
      data.audience === 'student' || data.audience === 'teacher'
        ? data.audience
        : (await teacherOrgs).has(orgId)
          ? 'teacher'
          : 'student';
    const key = `${orgId}|${teacherId ?? '*'}|${audience}|${feature}`;
    let result = memo.get(key);
    if (!result) {
      result = (async () => {
        if (audience === 'teacher') {
          const owner = { teacherId: teacherId ?? userId, orgId };
          return (
            (await isFeatureEnabledFor(owner, feature)) && (await isFeatureEnabledFor(owner, 'notifications'))
          );
        }
        const owners = teacherId ? [teacherId] : await teachersOfStudentIn(orgId);
        for (const t of owners) {
          const side = await studentFeaturesFor({ teacherId: t, orgId });
          if (side.features.has(feature) && side.features.has('notifications')) return true;
        }
        return false;
      })();
      memo.set(key, result);
    }
    return result;
  };
  return check;
}

async function visibleRows(userId: string, db: Db, onlyUnread = false): Promise<Row[]> {
  const [rows, prefs] = await Promise.all([
    db
      .select({
        id: notifications.id,
        orgId: notifications.orgId,
        feature: notifications.feature,
        type: notifications.type,
        title: notifications.title,
        body: notifications.body,
        href: notifications.href,
        data: notifications.data,
        readAt: notifications.readAt,
        createdAt: notifications.createdAt,
      })
      .from(notifications)
      .leftJoin(
        notificationDismissals,
        and(
          eq(notificationDismissals.notificationId, notifications.id),
          eq(notificationDismissals.userId, userId),
        ),
      )
      .where(
        and(
          eq(notifications.userId, userId),
          isNull(notificationDismissals.notificationId),
          onlyUnread ? isNull(notifications.readAt) : undefined,
        ),
      )
      .orderBy(desc(notifications.createdAt), desc(notifications.id))
      .limit(WINDOW),
    db.select().from(notificationPreferences).where(eq(notificationPreferences.userId, userId)),
  ]);
  const check = createVisibilityCheck(userId, db);
  const out: Row[] = [];
  for (const r of rows) {
    if (!resolveDelivery(prefs, r.type, r.feature).inApp) continue;
    if (await check(r)) out.push(r);
  }
  return out;
}

function toItem(r: Row): InboxItem {
  const info = notificationTypeInfo(r.type);
  return {
    id: r.id,
    type: r.type,
    feature: r.feature,
    category: categoryOf(r.type, r.feature),
    title: r.title,
    body: r.body,
    href: r.href,
    actionLabel: actionLabelOf(r.type),
    secondary: info?.secondary
      ? {
          label: info.secondary.label,
          href: r.data?.audience === 'student' ? info.secondary.studentHref : info.secondary.teacherHref,
        }
      : null,
    icon: info?.icon ?? 'Bell',
    tone: info?.tone ?? 'neutral',
    createdAt: r.createdAt.toISOString(),
    read: r.readAt !== null,
  };
}

export function matchesFilter(item: Pick<InboxItem, 'read' | 'category'>, filter: InboxFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'unread') return !item.read;
  return item.category === filter;
}

/** The person's notifications, newest first, with gating, preferences and dismissals applied. */
export async function listInbox(
  userId: string,
  { filter = 'all', limit = 100 }: { filter?: InboxFilter; limit?: number } = {},
  db: Db = getDb(),
): Promise<{ items: InboxItem[]; counts: Record<string, number>; dismissed: number }> {
  const rows = (await visibleRows(userId, db)).map(toItem);
  const counts: Record<string, number> = { all: rows.length, unread: rows.filter((r) => !r.read).length };
  for (const r of rows) counts[r.category] = (counts[r.category] ?? 0) + 1;
  const [d] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(notificationDismissals)
    .where(eq(notificationDismissals.userId, userId));
  return { items: rows.filter((r) => matchesFilter(r, filter)).slice(0, limit), counts, dismissed: d?.n ?? 0 };
}

/** The bell: unread count and the newest items (unread first). */
export async function bellSnapshot(
  userId: string,
  db: Db = getDb(),
): Promise<{ unread: number; items: InboxItem[]; total: number }> {
  const items = (await visibleRows(userId, db)).map(toItem);
  const unread = items.filter((i) => !i.read);
  return {
    unread: unread.length,
    items: [...unread, ...items.filter((i) => i.read)].slice(0, 6),
    total: items.length,
  };
}

/** Unread count the bell shows (gated). */
export async function visibleUnreadCount(userId: string, db: Db = getDb()): Promise<number> {
  return (await visibleRows(userId, db, true)).length;
}

export async function markNotificationsRead(
  userId: string,
  ids: readonly string[] | 'all',
  db: Db = getDb(),
): Promise<number> {
  const rows = await db
    .update(notifications)
    .set({ readAt: new Date() })
    .where(
      and(
        eq(notifications.userId, userId),
        isNull(notifications.readAt),
        ids === 'all' ? undefined : inArray(notifications.id, ids.length ? [...ids] : ['-']),
      ),
    )
    .returning({ id: notifications.id });
  return rows.length;
}

/** Marks read every unread notification of `type` whose data has `dedupeKey` (e.g. on opening a conversation). */
export async function markReadByKey(userId: string, type: string, dedupeKey: string, db: Db = getDb()) {
  await db
    .update(notifications)
    .set({ readAt: new Date() })
    .where(
      and(
        eq(notifications.userId, userId),
        eq(notifications.type, type),
        isNull(notifications.readAt),
        sql`${notifications.data} ->> 'dedupeKey' = ${dedupeKey}`,
      ),
    );
}

export async function dismissNotification(userId: string, id: string, db: Db = getDb()): Promise<boolean> {
  const [own] = await db
    .select({ id: notifications.id })
    .from(notifications)
    .where(and(eq(notifications.id, id), eq(notifications.userId, userId)))
    .limit(1);
  if (!own) return false;
  await db.insert(notificationDismissals).values({ userId, notificationId: id }).onConflictDoNothing();
  await markNotificationsRead(userId, [id], db);
  return true;
}

export async function restoreDismissed(userId: string, db: Db = getDb()): Promise<number> {
  const rows = await db
    .delete(notificationDismissals)
    .where(eq(notificationDismissals.userId, userId))
    .returning({ id: notificationDismissals.notificationId });
  return rows.length;
}
