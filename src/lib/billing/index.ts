import 'server-only';
import { eq } from 'drizzle-orm';
import { platformFeatures, pricingSettings, teacherFeatures } from '@/db/schema';
import { getDb, type Db } from '@/lib/db';
import { isFeatureKey, type FeatureKey } from '@/lib/features/keys';
import { DEFAULT_PRICING_SETTINGS, priceFor, type PriceBreakdown, type PricingSettings } from './pricing';

export * from './pricing';

/** Current prices and base fee from the database (admin-editable), with catalog defaults as fallback. */
export async function loadPricingSettings(db: Db = getDb()): Promise<PricingSettings> {
  const [settings] = await db
    .select()
    .from(pricingSettings)
    .where(eq(pricingSettings.id, 'default'))
    .limit(1);
  const rows = await db
    .select({ key: platformFeatures.key, price: platformFeatures.monthlyPricePaise })
    .from(platformFeatures);
  const prices: Partial<Record<FeatureKey, number>> = {};
  for (const r of rows) if (isFeatureKey(r.key)) prices[r.key] = r.price;
  return {
    currency: 'INR',
    baseFeePaise: settings?.baseFeePaise ?? DEFAULT_PRICING_SETTINGS.baseFeePaise,
    taxRateBps: settings?.taxRateBps ?? DEFAULT_PRICING_SETTINGS.taxRateBps,
    prices,
  };
}

/**
 * A teacher's current monthly cost from their saved selection — a feature the admin switched off on the platform
 * isn't billed.
 */
export async function teacherMonthlyCost(userId: string, db: Db = getDb()): Promise<PriceBreakdown> {
  const [rows, platform] = await Promise.all([
    db.select({ key: teacherFeatures.featureKey }).from(teacherFeatures).where(eq(teacherFeatures.userId, userId)),
    db.select().from(platformFeatures),
  ]);
  const state = new Map(platform.map((p) => [p.key, p]));
  const billable = rows
    .map((r) => r.key)
    .filter(isFeatureKey)
    .filter((k) => (state.get(k)?.status ?? 'off') !== 'off');
  return priceFor(billable, await loadPricingSettings(db));
}
