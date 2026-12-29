import 'server-only';
import { eq, sql } from 'drizzle-orm';
import { pricingSettings } from '@/db/schema';
import { audit, diffOf } from '@/lib/audit';
import { baseFeeFor, loadPricingSettings, type PricingSettings } from '@/lib/billing';
import type { AdminContext } from '@/lib/context';
import { getDb, withTransaction, type Db } from '@/lib/db';
import { applyBps, rupeesToPaise } from '@/lib/money';
import { activeTeacherIds } from './people';
import { num, queryRows } from './sql';

/**
 * Revenue model: a teacher's monthly price = base fee (only with at least one paid feature) + the prices of the features they selected that are not
 * switched off at the platform, plus tax. "Projected monthly revenue" sums this over all active teachers.
 */

export interface TeacherRevenueRow {
  userId: string;
  name: string;
  email: string;
  features: number;
  featuresPaise: number;
  totalPaise: number;
}

export interface RevenueTotals {
  teachers: number;
  basePaise: number;
  featuresPaise: number;
  taxPaise: number;
  totalPaise: number;
}

function totalWithTax(settings: PricingSettings, featuresPaise: number): number {
  const subtotal = baseFeeFor(featuresPaise, settings) + featuresPaise;
  return subtotal + applyBps(subtotal, settings.taxRateBps);
}

/** SQL of per-teacher feature price sums (selected features whose platform status isn't off). */
function teacherPriceSql(db: Db) {
  return sql`
    select t.id as user_id,
           count(pf.key) filter (where pf.status <> 'off')::int as features,
           coalesce(sum(pf.monthly_price_paise) filter (where pf.status <> 'off'), 0)::bigint as features_paise
      from (${activeTeacherIds(db)}) as t
      left join teacher_features tf on tf.user_id = t.id
      left join platform_features pf on pf.key = tf.feature_key
     group by t.id`;
}

export async function revenueTotals(db: Db = getDb()): Promise<RevenueTotals> {
  const settings = await loadPricingSettings(db);
  const [r] = await queryRows<{ teachers: unknown; paying: unknown; features_paise: unknown }>(
    db,
    sql`select count(*)::int as teachers, count(*) filter (where features_paise > 0)::int as paying, coalesce(sum(features_paise), 0)::bigint as features_paise
          from (${teacherPriceSql(db)}) as p`,
  );
  const teachers = num(r?.teachers);
  const featuresPaise = num(r?.features_paise);
  const basePaise = settings.baseFeePaise * num(r?.paying);
  const taxPaise = applyBps(basePaise + featuresPaise, settings.taxRateBps);
  return { teachers, basePaise, featuresPaise, taxPaise, totalPaise: basePaise + featuresPaise + taxPaise };
}

export async function teacherRevenue(
  opts: { limit: number; offset: number; q?: string },
  db: Db = getDb(),
): Promise<{ rows: TeacherRevenueRow[]; total: number }> {
  const settings = await loadPricingSettings(db);
  const search = opts.q ? `%${opts.q.replace(/[%_\\]/g, (c) => `\\${c}`)}%` : null;
  const where = search ? sql`where u.name ilike ${search} or u.email ilike ${search}` : sql``;
  const rows = await queryRows<{
    user_id: string;
    name: string;
    email: string;
    features: unknown;
    features_paise: unknown;
    total: unknown;
  }>(
    db,
    sql`select p.user_id, u.name, u.email, p.features, p.features_paise, count(*) over ()::int as total
          from (${teacherPriceSql(db)}) as p
          join users u on u.id = p.user_id
          ${where}
         order by p.features_paise desc, u.name asc
         limit ${opts.limit} offset ${opts.offset}`,
  );
  return {
    total: num(rows[0]?.total),
    rows: rows.map((r) => {
      const featuresPaise = num(r.features_paise);
      return {
        userId: r.user_id,
        name: r.name,
        email: r.email,
        features: num(r.features),
        featuresPaise,
        totalPaise: totalWithTax(settings, featuresPaise),
      };
    }),
  };
}

/** Monthly price per teacher for a set of teachers (usage dashboard). */
export async function monthlyPriceFor(teacherIds: string[], db: Db = getDb()): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (!teacherIds.length) return out;
  const settings = await loadPricingSettings(db);
  const rows = await queryRows<{ user_id: string; features_paise: unknown }>(
    db,
    sql`select p.user_id, p.features_paise from (${teacherPriceSql(db)}) as p
         where p.user_id in (${sql.join(
           teacherIds.map((id) => sql`${id}`),
           sql`, `,
         )})`,
  );
  for (const r of rows) out.set(r.user_id, totalWithTax(settings, num(r.features_paise)));
  return out;
}

export async function updatePricingSettings(
  ctx: AdminContext,
  input: { baseFeeRupees: number; taxRatePct: number },
): Promise<{ baseFeePaise: number; taxRateBps: number }> {
  const baseFeePaise = rupeesToPaise(input.baseFeeRupees);
  const taxRateBps = Math.round(input.taxRatePct * 100);
  return withTransaction(async (tx) => {
    const before = await loadPricingSettings(tx);
    await tx
      .insert(pricingSettings)
      .values({ id: 'default', baseFeePaise, taxRateBps, updatedById: ctx.userId })
      .onConflictDoUpdate({
        target: pricingSettings.id,
        set: { baseFeePaise, taxRateBps, updatedById: ctx.userId, updatedAt: new Date() },
      });
    const diff = diffOf(
      { baseFeePaise: before.baseFeePaise, taxRateBps: before.taxRateBps },
      { baseFeePaise, taxRateBps },
    );
    if (Object.keys(diff).length) {
      await audit(
        { userId: ctx.userId },
        'pricing.settings_updated',
        { type: 'pricing', id: 'default' },
        diff,
        {
          db: tx,
        },
      );
    }
    return { baseFeePaise, taxRateBps };
  });
}

export async function loadPricingRow(db: Db = getDb()) {
  const [row] = await db.select().from(pricingSettings).where(eq(pricingSettings.id, 'default')).limit(1);
  return row ?? null;
}
