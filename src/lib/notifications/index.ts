import 'server-only';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { notifications, users } from '@/db/schema';
import { getDb, type Db } from '@/lib/db';
import { getEnv } from '@/lib/env';
import { isFeatureEnabledFor, studentFeaturesFor } from '@/lib/features/engine';
import type { FeatureKey } from '@/lib/features/keys';
import { notificationEmailJob } from '@/lib/jobs/platform';
import { enqueue } from '@/lib/jobs/queue';
import { logger } from '@/lib/logger';

export interface NotifyInput {
  /** Feature emitting the notification (it must be effective, or nothing is sent). */
  feature: FeatureKey;
  /** "<feature>.<event>", e.g. "assignments.submitted". */
  type: string;
  orgId: string;
  /** The teacher whose features decide delivery (the class/batch owner). */
  teacherId: string;
  /** Whose side of the feature applies: a student recipient needs the student side to be on. */
  audience: 'teacher' | 'student';
  userIds: readonly string[];
  title: string;
  body?: string;
  /** In-app path, e.g. "/teach/classes/cls_…". Emails link to APP_URL + href. */
  href?: string;
  data?: Record<string, unknown>;
  /** Also send an email copy (queued; one per recipient). */
  email?: boolean | { actionLabel?: string };
  db?: Db;
}

export type NotifyResult =
  | { delivered: number; emailed: number; suppressed: false }
  | {
      delivered: 0;
      emailed: 0;
      suppressed: true;
      reason: 'feature_off' | 'notifications_off' | 'no_recipients';
    };

/**
 * Writes in-app notifications (and queues email copies). Suppressed entirely when the emitting feature is not
 * effective for the teacher (student side for student recipients) or when `notifications` is off for that teacher.
 */
export async function notify(input: NotifyInput): Promise<NotifyResult> {
  const recipients = [...new Set(input.userIds)];
  if (recipients.length === 0) return { delivered: 0, emailed: 0, suppressed: true, reason: 'no_recipients' };
  const owner = { teacherId: input.teacherId, orgId: input.orgId };

  const featureOn =
    input.audience === 'student'
      ? (await studentFeaturesFor(owner)).features.has(input.feature)
      : await isFeatureEnabledFor(owner, input.feature);
  if (!featureOn) return { delivered: 0, emailed: 0, suppressed: true, reason: 'feature_off' };
  const notificationsOn =
    input.audience === 'student'
      ? (await studentFeaturesFor(owner)).features.has('notifications')
      : await isFeatureEnabledFor(owner, 'notifications');
  if (!notificationsOn) return { delivered: 0, emailed: 0, suppressed: true, reason: 'notifications_off' };

  const db = input.db ?? getDb();
  const rows = await db
    .insert(notifications)
    .values(
      recipients.map((userId) => ({
        userId,
        orgId: input.orgId,
        feature: input.feature,
        type: input.type,
        title: input.title,
        body: input.body ?? null,
        href: input.href ?? null,
        data: input.data ?? null,
      })),
    )
    .returning({ id: notifications.id, userId: notifications.userId });

  let emailed = 0;
  if (input.email) {
    const people = await db
      .select({ id: users.id, email: users.email, disabledAt: users.disabledAt })
      .from(users)
      .where(inArray(users.id, recipients));
    const emailById = new Map(people.filter((p) => !p.disabledAt).map((p) => [p.id, p.email]));
    const appUrl = getEnv().appUrl;
    const actionLabel = typeof input.email === 'object' ? input.email.actionLabel : undefined;
    for (const row of rows) {
      const to = emailById.get(row.userId);
      if (!to) continue;
      await enqueue(
        notificationEmailJob,
        {
          to: [to],
          template: 'notification',
          data: {
            title: input.title,
            ...(input.body ? { body: input.body } : {}),
            ...(input.href
              ? { url: `${appUrl}${input.href}`, actionLabel: actionLabel ?? 'Open in Debrief' }
              : {}),
          },
          idempotencyKey: `notification:${row.id}`,
        },
        { orgId: input.orgId, teacherId: input.teacherId, dedupeKey: `notification-email:${row.id}`, db },
      );
      emailed += 1;
    }
  }
  logger.debug({ type: input.type, feature: input.feature, delivered: rows.length, emailed }, 'notify');
  return { delivered: rows.length, emailed, suppressed: false };
}

/** Unread count for the bell. */
export async function unreadCount(userId: string, db: Db = getDb()): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(notifications)
    .where(and(eq(notifications.userId, userId), isNull(notifications.readAt)));
  return row?.n ?? 0;
}

/** Marks notifications read (only the user's own). Pass no ids to mark all. */
export async function markRead(userId: string, ids?: readonly string[], db: Db = getDb()): Promise<number> {
  const rows = await db
    .update(notifications)
    .set({ readAt: new Date() })
    .where(
      and(
        eq(notifications.userId, userId),
        isNull(notifications.readAt),
        ids && ids.length ? inArray(notifications.id, [...ids]) : undefined,
      ),
    )
    .returning({ id: notifications.id });
  return rows.length;
}
