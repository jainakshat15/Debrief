import 'server-only';
import { and, eq, gte, inArray, isNull } from 'drizzle-orm';
import {
  notificationDismissals,
  notificationPreferences,
  notificationSettings,
  notifications,
  users,
} from '@/db/schema';
import { getDb, type Db } from '@/lib/db';
import { addDays, fromZonedDateTime, toDateKey } from '@/lib/dates';
import { getEnv } from '@/lib/env';
import { enqueue, sendEmailJob } from '@/lib/jobs';
import { logger } from '@/lib/logger';
import { categoryOf, type NotificationCategory } from '../catalog';
import { createVisibilityCheck } from './inbox';
import { resolveDelivery } from './preferences';

/** When the digest goes out (wall-clock, Asia/Kolkata — most Debrief users). */
export const DIGEST_TIME = '18:00';
export const DIGEST_TIME_ZONE = 'Asia/Kolkata';

const CATEGORY_NOUN: Record<NotificationCategory, [string, string]> = {
  class: ['class update', 'class updates'],
  grading: ['grading update', 'grading updates'],
  students: ['student alert', 'student alerts'],
  messages: ['message', 'messages'],
  content: ['new study material', 'new study materials'],
  other: ['other update', 'other updates'],
};

export interface DigestSection {
  category: NotificationCategory;
  count: number;
  titles: string[];
}

export interface Digest {
  total: number;
  sections: DigestSection[];
  /** One line: "3 messages · 2 grading updates · 1 class update". */
  summary: string;
}

/** Groups a person's notifications for the digest (pure). Categories ordered by how many items they have. */
export function groupForDigest(rows: readonly { type: string; feature: string; title: string }[]): Digest {
  const map = new Map<NotificationCategory, DigestSection>();
  for (const r of rows) {
    const category = categoryOf(r.type, r.feature);
    const s = map.get(category) ?? { category, count: 0, titles: [] };
    s.count += 1;
    if (s.titles.length < 3) s.titles.push(r.title);
    map.set(category, s);
  }
  const sections = [...map.values()].sort((a, b) => b.count - a.count || a.category.localeCompare(b.category));
  const summary = sections
    .map((s) => `${s.count} ${CATEGORY_NOUN[s.category][s.count === 1 ? 0 : 1]}`)
    .join(' · ');
  return { total: rows.length, sections, summary };
}

/** The body of the digest email (the platform `notification` template renders it as one paragraph). */
export function digestBody(d: Digest): string {
  const highlights = d.sections
    .flatMap((s) => s.titles)
    .slice(0, 4)
    .map((t) => `“${t}”`)
    .join(', ');
  return `${d.summary}. Latest: ${highlights}.`;
}

/** Next digest instant after `now`. */
export function nextDigestAt(now: Date = new Date()): Date {
  const today = fromZonedDateTime(toDateKey(now, DIGEST_TIME_ZONE), DIGEST_TIME, DIGEST_TIME_ZONE);
  return today > now ? today : fromZonedDateTime(toDateKey(addDays(now, 1), DIGEST_TIME_ZONE), DIGEST_TIME, DIGEST_TIME_ZONE);
}

/**
 * Sends one email per person with the unread, not-yet-emailed, visible notifications of the last 24 hours, grouped by
 * category. Skips people who turned the digest off and types they get instant emails for; marks included rows as
 * emailed so nothing is sent twice.
 */
export async function runDailyDigest(now: Date = new Date(), db: Db = getDb()): Promise<{ sent: number; people: number }> {
  const since = addDays(now, -1);
  const rows = await db
    .select({
      id: notifications.id,
      userId: notifications.userId,
      orgId: notifications.orgId,
      feature: notifications.feature,
      type: notifications.type,
      title: notifications.title,
      data: notifications.data,
    })
    .from(notifications)
    .leftJoin(
      notificationDismissals,
      and(
        eq(notificationDismissals.notificationId, notifications.id),
        eq(notificationDismissals.userId, notifications.userId),
      ),
    )
    .where(
      and(
        isNull(notifications.readAt),
        isNull(notifications.emailedAt),
        isNull(notificationDismissals.notificationId),
        gte(notifications.createdAt, since),
      ),
    );
  const byUser = new Map<string, typeof rows>();
  for (const r of rows) byUser.set(r.userId, [...(byUser.get(r.userId) ?? []), r]);
  if (byUser.size === 0) return { sent: 0, people: 0 };

  const userIds = [...byUser.keys()];
  const [people, settings, prefs] = await Promise.all([
    db
      .select({ id: users.id, email: users.email, name: users.name, disabledAt: users.disabledAt })
      .from(users)
      .where(inArray(users.id, userIds)),
    db.select().from(notificationSettings).where(inArray(notificationSettings.userId, userIds)),
    db.select().from(notificationPreferences).where(inArray(notificationPreferences.userId, userIds)),
  ]);
  const appUrl = getEnv().appUrl;
  let sent = 0;
  for (const person of people) {
    if (person.disabledAt) continue;
    if (settings.find((s) => s.userId === person.id)?.dailyDigest === false) continue;
    const mine = prefs.filter((p) => p.userId === person.id);
    const check = createVisibilityCheck(person.id, db);
    const include = [];
    for (const r of byUser.get(person.id) ?? []) {
      const d = resolveDelivery(mine, r.type, r.feature);
      // Instant-email types were already emailed; types turned off in-app are not part of the digest either.
      if (d.email || !d.inApp) continue;
      if (await check(r)) include.push(r);
    }
    if (include.length === 0) continue;
    const digest = groupForDigest(include);
    const isTeacher = include.some((r) => r.data?.audience === 'teacher');
    const dayKey = toDateKey(now, DIGEST_TIME_ZONE);
    await enqueue(
      sendEmailJob,
      {
        to: [person.email],
        template: 'notification',
        data: {
          title: `Your Debrief day: ${digest.total} ${digest.total === 1 ? 'update' : 'updates'}`,
          body: digestBody(digest),
          url: `${appUrl}${isTeacher ? '/teach/notifications' : '/learn/notifications'}`,
          actionLabel: 'See all notifications',
        },
        idempotencyKey: `digest:${person.id}:${dayKey}`,
      },
      { dedupeKey: `notifications-digest:${person.id}:${dayKey}`, db },
    );
    await db
      .update(notifications)
      .set({ emailedAt: now })
      .where(inArray(notifications.id, include.map((r) => r.id)));
    await db
      .insert(notificationSettings)
      .values({ userId: person.id, lastDigestAt: now })
      .onConflictDoUpdate({ target: notificationSettings.userId, set: { lastDigestAt: now } });
    sent += 1;
  }
  logger.info({ sent, people: people.length }, 'notifications: daily digest');
  return { sent, people: people.length };
}
