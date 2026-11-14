import 'server-only';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { notifications } from '@/db/schema';
import { getDb, type Db } from '@/lib/db';
import type { FeatureKey } from '@/lib/features/keys';
import { notify, type NotifyResult } from '@/lib/notifications';
import { actionLabelOf } from '../catalog';
import { defaultDelivery } from './preferences';

export interface NotifyUsersInput {
  feature: FeatureKey;
  /** "<feature>.<event>" — register it in notifications/catalog.ts for a label and one-click action. */
  type: string;
  orgId: string;
  /** The teacher whose features decide delivery (the class / batch / conversation owner). */
  teacherId: string;
  audience: 'teacher' | 'student';
  userIds: readonly string[];
  title: string;
  body?: string;
  href?: string;
  data?: Record<string, unknown>;
  /**
   * Skip people who still have an unread notification with the same type and key (e.g. one "new messages"
   * notification per conversation until it is read).
   */
  dedupeKey?: string;
  db?: Db;
}

export interface NotifyUsersResult {
  delivered: number;
  emailed: number;
  /** Already notified (dedupe) or turned this type off. */
  skipped: number;
  /** Why nothing (or not everything) went out, if anything was blocked. */
  suppressed: Extract<NotifyResult, { suppressed: true }>['reason'] | null;
}

/**
 * `notify()` (which gates on the feature and `notifications` and applies each person's preferences) plus what the
 * notifications feature adds: the type's default for instant email and its one-click action label from the
 * catalog, per-key dedupe, and `teacherId` / `audience` in `data` so the bell can hide the notification later if
 * the feature is turned off.
 */
export async function notifyUsers(input: NotifyUsersInput): Promise<NotifyUsersResult> {
  const db = input.db ?? getDb();
  let recipients = [...new Set(input.userIds)];
  let skipped = 0;
  if (input.dedupeKey && recipients.length) {
    const existing = await db
      .select({ userId: notifications.userId })
      .from(notifications)
      .where(
        and(
          inArray(notifications.userId, recipients),
          eq(notifications.type, input.type),
          isNull(notifications.readAt),
          sql`${notifications.data} ->> 'dedupeKey' = ${input.dedupeKey}`,
        ),
      );
    const already = new Set(existing.map((e) => e.userId));
    skipped = already.size;
    recipients = recipients.filter((id) => !already.has(id));
  }
  if (recipients.length === 0) return { delivered: 0, emailed: 0, skipped, suppressed: 'no_recipients' };

  const r = await notify({
    feature: input.feature,
    type: input.type,
    orgId: input.orgId,
    teacherId: input.teacherId,
    audience: input.audience,
    userIds: recipients,
    title: input.title,
    body: input.body,
    href: input.href,
    data: {
      ...input.data,
      teacherId: input.teacherId,
      audience: input.audience,
      ...(input.dedupeKey ? { dedupeKey: input.dedupeKey } : {}),
    },
    email: { actionLabel: actionLabelOf(input.type), byDefault: defaultDelivery(input.type).email },
    db,
  });
  if (r.suppressed) return { delivered: 0, emailed: 0, skipped, suppressed: r.reason };
  return { delivered: r.delivered, emailed: r.emailed, skipped: skipped + r.muted, suppressed: null };
}
