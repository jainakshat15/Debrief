import 'server-only';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { memberships, notificationPreferences, notifications, organizations, users } from '@/db/schema';
import { getDb, type Db } from '@/lib/db';
import { getEnv } from '@/lib/env';
import { isFeatureEnabledFor, studentFeaturesFor, teacherHasAccess } from '@/lib/features/engine';
import type { FeatureKey } from '@/lib/features/keys';
import { randomToken } from '@/lib/ids';
import { notificationEmailJob } from '@/lib/jobs/platform';
import { enqueue } from '@/lib/jobs/queue';
import { logger } from '@/lib/logger';
import { resolveDeliveryPreference, type Delivery } from './preferences';

export { resolveDeliveryPreference, type Delivery, type DeliveryPreference } from './preferences';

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
  /**
   * The default for an instant email copy (queued; one per recipient). Each recipient's notification preferences
   * override it: `true` / `{}` = email unless they turned email off; `{ byDefault: false }` = only people who chose
   * email for this type get one (the rest see it in the daily digest).
   */
  email?: boolean | { actionLabel?: string; byDefault?: boolean };
  /**
   * Apply each recipient's notification preferences (default true). Turn off only for messages people can't opt out
   * of (none today).
   */
  respectPreferences?: boolean;
  db?: Db;
}

export type NotifyResult =
  | {
      delivered: number;
      emailed: number;
      suppressed: false;
      /** Recipients who turned this type off (neither in-app nor email). */
      muted: number;
    }
  | {
      delivered: 0;
      emailed: 0;
      suppressed: true;
      reason: 'feature_off' | 'notifications_off' | 'no_recipients' | 'muted';
    };

/**
 * Recipients who still belong to the workspace: an active membership (a `student` membership for student recipients),
 * an account that isn't disabled and a workspace that isn't suspended. Ex-members get nothing.
 */
async function activeMembers(
  db: Db,
  orgId: string,
  userIds: readonly string[],
  audience: 'teacher' | 'student',
): Promise<string[]> {
  const rows = await db
    .selectDistinct({ userId: memberships.userId })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .innerJoin(organizations, eq(organizations.id, memberships.orgId))
    .where(
      and(
        eq(memberships.orgId, orgId),
        inArray(memberships.userId, [...userIds]),
        eq(memberships.status, 'active'),
        audience === 'student' ? eq(memberships.role, 'student') : undefined,
        isNull(users.disabledAt),
        sql`${organizations.status} <> 'suspended'`,
      ),
    );
  const ok = new Set(rows.map((r) => r.userId));
  return userIds.filter((id) => ok.has(id));
}

/** Delivery per recipient: their preference rows for the type or its feature, else the caller's defaults. */
async function deliveries(
  db: Db,
  userIds: readonly string[],
  type: string,
  feature: string,
  defaults: Delivery,
): Promise<Map<string, Delivery>> {
  const rows = await db
    .select({
      userId: notificationPreferences.userId,
      type: notificationPreferences.type,
      inApp: notificationPreferences.inApp,
      email: notificationPreferences.email,
    })
    .from(notificationPreferences)
    .where(and(inArray(notificationPreferences.userId, [...userIds]), inArray(notificationPreferences.type, [type, feature])));
  return new Map(
    userIds.map((id) => [
      id,
      resolveDeliveryPreference(
        rows.filter((r) => r.userId === id),
        type,
        feature,
        defaults,
      ),
    ]),
  );
}

/**
 * Notifies people. Suppressed entirely when the emitting feature is not effective for the teacher (student side for
 * student recipients, which needs the teacher's student portal on) or when `notifications` is off for that teacher
 * (or the teacher lost access). Recipients who are no longer active members of the workspace are dropped. Then each recipient's preferences apply:
 * an in-app row for people who keep the type on, an instant email copy (queued) for people who get email, nothing
 * for people who turned both off. Notifications emailed instantly are marked `emailedAt` so the daily digest skips
 * them.
 */
export async function notify(input: NotifyInput): Promise<NotifyResult> {
  if (new Set(input.userIds).size === 0) return { delivered: 0, emailed: 0, suppressed: true, reason: 'no_recipients' };
  const owner = { teacherId: input.teacherId, orgId: input.orgId };
  // A teacher who left, was disabled or whose institute is suspended no longer sends anything.
  if (!(await teacherHasAccess(owner))) return { delivered: 0, emailed: 0, suppressed: true, reason: 'feature_off' };

  const studentSide = input.audience === 'student' ? (await studentFeaturesFor(owner)).features : null;
  const featureOn = studentSide ? studentSide.has(input.feature) : await isFeatureEnabledFor(owner, input.feature);
  if (!featureOn) return { delivered: 0, emailed: 0, suppressed: true, reason: 'feature_off' };
  const notificationsOn = studentSide
    ? studentSide.has('notifications')
    : await isFeatureEnabledFor(owner, 'notifications');
  if (!notificationsOn) return { delivered: 0, emailed: 0, suppressed: true, reason: 'notifications_off' };

  const db = input.db ?? getDb();
  const recipients = await activeMembers(db, input.orgId, [...new Set(input.userIds)], input.audience);
  if (recipients.length === 0) return { delivered: 0, emailed: 0, suppressed: true, reason: 'no_recipients' };
  const emailOpts = typeof input.email === 'object' ? input.email : {};
  const defaults: Delivery = {
    inApp: true,
    email: typeof input.email === 'object' ? (input.email.byDefault ?? true) : input.email === true,
  };
  const plan =
    input.respectPreferences === false
      ? new Map(recipients.map((id) => [id, defaults]))
      : await deliveries(db, recipients, input.type, input.feature, defaults);
  const inApp = recipients.filter((id) => plan.get(id)?.inApp);
  const wantsEmail = new Set(recipients.filter((id) => plan.get(id)?.email));
  const muted = recipients.filter((id) => !plan.get(id)?.inApp && !plan.get(id)?.email).length;
  if (inApp.length === 0 && wantsEmail.size === 0) {
    return { delivered: 0, emailed: 0, suppressed: true, reason: 'muted' };
  }

  const now = new Date();
  const rows = inApp.length
    ? await db
        .insert(notifications)
        .values(
          inApp.map((userId) => ({
            userId,
            orgId: input.orgId,
            feature: input.feature,
            type: input.type,
            title: input.title,
            body: input.body ?? null,
            href: input.href ?? null,
            data: input.data ?? null,
            emailedAt: wantsEmail.has(userId) ? now : null,
          })),
        )
        .returning({ id: notifications.id, userId: notifications.userId })
    : [];

  let emailed = 0;
  if (wantsEmail.size) {
    const people = await db
      .select({ id: users.id, email: users.email, disabledAt: users.disabledAt })
      .from(users)
      .where(inArray(users.id, [...wantsEmail]));
    const emailById = new Map(people.filter((p) => !p.disabledAt).map((p) => [p.id, p.email]));
    const appUrl = getEnv().appUrl;
    const data = {
      title: input.title,
      ...(input.body ? { body: input.body } : {}),
      ...(input.href
        ? { url: `${appUrl}${input.href}`, actionLabel: emailOpts.actionLabel ?? 'Open in Debrief' }
        : {}),
    };
    // Email-only recipients have no notification row; key their copies by this call.
    const callKey = randomToken(12);
    const rowByUser = new Map(rows.map((r) => [r.userId, r.id]));
    for (const userId of wantsEmail) {
      const to = emailById.get(userId);
      if (!to) continue;
      const key = rowByUser.get(userId) ?? `${input.type}:${callKey}:${userId}`;
      await enqueue(
        notificationEmailJob,
        { to: [to], template: 'notification', data, idempotencyKey: `notification:${key}` },
        { orgId: input.orgId, teacherId: input.teacherId, dedupeKey: `notification-email:${key}`, db },
      );
      emailed += 1;
    }
  }
  logger.debug({ type: input.type, feature: input.feature, delivered: rows.length, emailed, muted }, 'notify');
  return { delivered: rows.length, emailed, suppressed: false, muted };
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
