import 'server-only';
import { and, eq, inArray } from 'drizzle-orm';
import { notificationPreferences, notificationSettings } from '@/db/schema';
import { getDb, type Db } from '@/lib/db';
import { notificationTypeInfo } from '../catalog';

export interface Delivery {
  inApp: boolean;
  email: boolean;
}

export interface PreferenceRow {
  userId: string;
  type: string;
  inApp: boolean;
  email: boolean;
}

/** Defaults when the person hasn't chosen: in-app on; email per the type's default. */
export function defaultDelivery(type: string): Delivery {
  return { inApp: true, email: notificationTypeInfo(type)?.defaultEmail ?? false };
}

/**
 * Resolves one person's delivery for a type. Most specific wins: a row for the exact type, then a row for the
 * whole feature (`type` = feature key), then the type's defaults. Pure.
 */
export function resolveDelivery(
  rows: readonly Pick<PreferenceRow, 'type' | 'inApp' | 'email'>[],
  type: string,
  feature: string,
): Delivery {
  const exact = rows.find((r) => r.type === type);
  if (exact) return { inApp: exact.inApp, email: exact.email };
  const byFeature = rows.find((r) => r.type === feature);
  if (byFeature) return { inApp: byFeature.inApp, email: byFeature.email };
  return defaultDelivery(type);
}

/** Delivery per recipient for one type. */
export async function deliveryFor(
  userIds: readonly string[],
  type: string,
  feature: string,
  db: Db = getDb(),
): Promise<Map<string, Delivery>> {
  const out = new Map<string, Delivery>();
  if (userIds.length === 0) return out;
  const rows = await db
    .select()
    .from(notificationPreferences)
    .where(
      and(
        inArray(notificationPreferences.userId, [...userIds]),
        inArray(notificationPreferences.type, [type, feature]),
      ),
    );
  for (const id of userIds) {
    out.set(
      id,
      resolveDelivery(
        rows.filter((r) => r.userId === id),
        type,
        feature,
      ),
    );
  }
  return out;
}

export async function loadPreferences(userId: string, db: Db = getDb()) {
  const [rows, settings] = await Promise.all([
    db.select().from(notificationPreferences).where(eq(notificationPreferences.userId, userId)),
    db.select().from(notificationSettings).where(eq(notificationSettings.userId, userId)).limit(1),
  ]);
  return { rows, dailyDigest: settings[0]?.dailyDigest ?? true };
}

export async function savePreference(
  userId: string,
  input: { type: string; inApp: boolean; email: boolean },
  db: Db = getDb(),
): Promise<void> {
  await db
    .insert(notificationPreferences)
    .values({ userId, type: input.type, inApp: input.inApp, email: input.email })
    .onConflictDoUpdate({
      target: [notificationPreferences.userId, notificationPreferences.type],
      set: { inApp: input.inApp, email: input.email, updatedAt: new Date() },
    });
}

export async function saveDailyDigest(userId: string, dailyDigest: boolean, db: Db = getDb()): Promise<void> {
  await db
    .insert(notificationSettings)
    .values({ userId, dailyDigest })
    .onConflictDoUpdate({
      target: notificationSettings.userId,
      set: { dailyDigest, updatedAt: new Date() },
    });
}

/** Types hidden in-app for a user (exact types and whole features). */
export function hiddenInApp(rows: readonly Pick<PreferenceRow, 'type' | 'inApp'>[]): Set<string> {
  return new Set(rows.filter((r) => !r.inApp).map((r) => r.type));
}
