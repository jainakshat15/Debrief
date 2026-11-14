import 'server-only';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { notifications, users } from '@/db/schema';
import { getDb, type Db } from '@/lib/db';
import { getEnv } from '@/lib/env';
import { isFeatureEnabledFor, studentFeaturesFor } from '@/lib/features/engine';
import type { FeatureKey } from '@/lib/features/keys';
import { enqueue, notificationEmailJob } from '@/lib/jobs';
import { notify, type NotifyResult } from '@/lib/notifications';
import { actionLabelOf } from '../catalog';
import { deliveryFor } from './preferences';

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
  skipped: number;
  /** Why nothing (or not everything) went out, if anything was blocked. */
  suppressed: Extract<NotifyResult, { suppressed: true }>['reason'] | null;
}

/**
 * `notify()` with each person's preferences applied: in-app rows for people who keep the type on, an instant email
 * for people who chose email (the rest get it in the daily digest), and nothing for people who turned both off.
 * Gating (the feature and `notifications` for the owning teacher) is enforced by the platform `notify()`; email-only
 * recipients are gated here the same way. `teacherId` and `audience` are stored in `data` so the bell can hide the
 * notification later if the feature is turned off.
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

  const prefs = await deliveryFor(recipients, input.type, input.feature, db);
  const inAppEmail = recipients.filter((id) => prefs.get(id)?.inApp && prefs.get(id)?.email);
  const inAppOnly = recipients.filter((id) => prefs.get(id)?.inApp && !prefs.get(id)?.email);
  const emailOnly = recipients.filter((id) => !prefs.get(id)?.inApp && prefs.get(id)?.email);

  const data = {
    ...input.data,
    teacherId: input.teacherId,
    audience: input.audience,
    ...(input.dedupeKey ? { dedupeKey: input.dedupeKey } : {}),
  };
  const base = {
    feature: input.feature,
    type: input.type,
    orgId: input.orgId,
    teacherId: input.teacherId,
    audience: input.audience,
    title: input.title,
    body: input.body,
    href: input.href,
    data,
    db,
  };
  let delivered = 0;
  let emailed = 0;
  let suppressed: NotifyUsersResult['suppressed'] = null;
  for (const [userIds, email] of [
    [inAppEmail, { actionLabel: actionLabelOf(input.type) }],
    [inAppOnly, false],
  ] as const) {
    if (!userIds.length) continue;
    const r = await notify({ ...base, userIds, email });
    if (r.suppressed) suppressed = r.reason;
    delivered += r.delivered;
    emailed += r.emailed;
  }
  if (emailOnly.length && !suppressed) {
    if (await deliveryAllowed(input)) emailed += await emailDirect(input, emailOnly, db);
    else suppressed = 'feature_off';
  }
  return { delivered, emailed, skipped, suppressed };
}

/** Same gate as `notify()`: the feature and `notifications` are on for the owning teacher (student side for students). */
export async function deliveryAllowed(input: {
  feature: FeatureKey;
  orgId: string;
  teacherId: string;
  audience: 'teacher' | 'student';
}): Promise<boolean> {
  const owner = { teacherId: input.teacherId, orgId: input.orgId };
  if (input.audience === 'student') {
    const side = await studentFeaturesFor(owner);
    return side.features.has(input.feature) && side.features.has('notifications');
  }
  return (
    (await isFeatureEnabledFor(owner, input.feature)) && (await isFeatureEnabledFor(owner, 'notifications'))
  );
}

async function emailDirect(input: NotifyUsersInput, userIds: readonly string[], db: Db): Promise<number> {
  const people = await db
    .select({ id: users.id, email: users.email, disabledAt: users.disabledAt })
    .from(users)
    .where(inArray(users.id, [...userIds]));
  const appUrl = getEnv().appUrl;
  let n = 0;
  for (const p of people) {
    if (p.disabledAt) continue;
    const key = `${input.type}:${input.dedupeKey ?? Date.now()}:${p.id}`;
    await enqueue(
      notificationEmailJob,
      {
        to: [p.email],
        template: 'notification',
        data: {
          title: input.title,
          ...(input.body ? { body: input.body } : {}),
          ...(input.href ? { url: `${appUrl}${input.href}`, actionLabel: actionLabelOf(input.type) } : {}),
        },
        idempotencyKey: key,
      },
      { orgId: input.orgId, teacherId: input.teacherId, dedupeKey: `notification-email:${key}`, db },
    );
    n += 1;
  }
  return n;
}
