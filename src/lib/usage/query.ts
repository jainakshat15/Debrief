import 'server-only';
import { and, desc, eq, gte, isNotNull, lt, sql, type SQL } from 'drizzle-orm';
import { aiUsage, usageEvents } from '@/db/schema';
import { getDb, type Db } from '@/lib/db';
import { DEFAULT_TIME_ZONE } from '@/lib/dates';

/** Aggregations for the admin usage dashboard. All take a half-open [from, to) range. */

export interface UsageRange {
  from: Date;
  to: Date;
  /** Day buckets are computed in this zone. */
  timeZone?: string;
}

export interface UsageFilter {
  orgId?: string;
  teacherId?: string;
  feature?: string;
}

function eventFilters(range: UsageRange, filter: UsageFilter = {}): SQL {
  const conds: (SQL | undefined)[] = [
    gte(usageEvents.createdAt, range.from),
    lt(usageEvents.createdAt, range.to),
    filter.orgId ? eq(usageEvents.orgId, filter.orgId) : undefined,
    filter.teacherId ? eq(usageEvents.teacherId, filter.teacherId) : undefined,
    filter.feature ? eq(usageEvents.feature, filter.feature) : undefined,
  ];
  return and(...conds.filter((c): c is SQL => c !== undefined)) as SQL;
}

function dayBucket(range: UsageRange) {
  const tz = range.timeZone ?? DEFAULT_TIME_ZONE;
  return sql<string>`to_char(date_trunc('day', ${usageEvents.createdAt} at time zone ${tz}), 'YYYY-MM-DD')`;
}

/** Distinct active users per day for a role. */
export async function dailyActiveUsers(
  range: UsageRange,
  role: 'teacher' | 'student',
  filter: UsageFilter = {},
  db: Db = getDb(),
): Promise<{ day: string; count: number }[]> {
  const day = dayBucket(range);
  return (
    db
      .select({ day, count: sql<number>`count(distinct ${usageEvents.userId})::int` })
      .from(usageEvents)
      .where(and(eventFilters(range, filter), eq(usageEvents.role, role), isNotNull(usageEvents.userId)))
      // Group/order by position: the bucket expression carries a bound parameter (time zone).
      .groupBy(sql`1`)
      .orderBy(sql`1`)
  );
}

/** Event counts (and quantity sums) by feature. */
export async function eventsByFeature(
  range: UsageRange,
  filter: UsageFilter = {},
  db: Db = getDb(),
): Promise<{ feature: string | null; events: number; quantity: number }[]> {
  return db
    .select({
      feature: usageEvents.feature,
      events: sql<number>`count(*)::int`,
      quantity: sql<number>`coalesce(sum(${usageEvents.quantity}), 0)::int`,
    })
    .from(usageEvents)
    .where(eventFilters(range, filter))
    .groupBy(usageEvents.feature)
    .orderBy(desc(sql`count(*)`));
}

/** Event counts by event name (drill-down for one feature). */
export async function eventsByName(
  range: UsageRange,
  filter: UsageFilter = {},
  db: Db = getDb(),
): Promise<{ event: string; events: number; quantity: number }[]> {
  return db
    .select({
      event: usageEvents.event,
      events: sql<number>`count(*)::int`,
      quantity: sql<number>`coalesce(sum(${usageEvents.quantity}), 0)::int`,
    })
    .from(usageEvents)
    .where(eventFilters(range, filter))
    .groupBy(usageEvents.event)
    .orderBy(desc(sql`count(*)`));
}

/** Per teacher: their own events, active students attributed to them, and AI spend. */
export async function usageByTeacher(
  range: UsageRange,
  filter: Omit<UsageFilter, 'teacherId'> = {},
  db: Db = getDb(),
): Promise<
  {
    teacherId: string;
    events: number;
    activeStudents: number;
    aiTokens: number;
    aiCostMicroUsd: number;
  }[]
> {
  const events = await db
    .select({
      teacherId: usageEvents.teacherId,
      events: sql<number>`count(*)::int`,
      activeStudents: sql<number>`count(distinct ${usageEvents.userId}) filter (where ${usageEvents.role} = 'student')::int`,
    })
    .from(usageEvents)
    .where(and(eventFilters(range, filter), isNotNull(usageEvents.teacherId)))
    .groupBy(usageEvents.teacherId);
  const ai = await aiUsageSummary(range, 'teacher', { orgId: filter.orgId }, db);
  const aiBy = new Map(ai.map((a) => [a.key, a]));
  const out = new Map<
    string,
    { teacherId: string; events: number; activeStudents: number; aiTokens: number; aiCostMicroUsd: number }
  >();
  for (const e of events) {
    if (!e.teacherId) continue;
    const a = aiBy.get(e.teacherId);
    out.set(e.teacherId, {
      teacherId: e.teacherId,
      events: e.events,
      activeStudents: e.activeStudents,
      aiTokens: a?.totalTokens ?? 0,
      aiCostMicroUsd: a?.costMicroUsd ?? 0,
    });
  }
  for (const a of ai) {
    if (a.key && !out.has(a.key)) {
      out.set(a.key, {
        teacherId: a.key,
        events: 0,
        activeStudents: 0,
        aiTokens: a.totalTokens,
        aiCostMicroUsd: a.costMicroUsd,
      });
    }
  }
  return [...out.values()].sort((x, y) => y.events - x.events);
}

/** Per workspace: events and distinct active teachers/students. */
export async function usageByOrg(
  range: UsageRange,
  db: Db = getDb(),
): Promise<{ orgId: string; events: number; activeTeachers: number; activeStudents: number }[]> {
  const rows = await db
    .select({
      orgId: usageEvents.orgId,
      events: sql<number>`count(*)::int`,
      activeTeachers: sql<number>`count(distinct ${usageEvents.userId}) filter (where ${usageEvents.role} = 'teacher')::int`,
      activeStudents: sql<number>`count(distinct ${usageEvents.userId}) filter (where ${usageEvents.role} = 'student')::int`,
    })
    .from(usageEvents)
    .where(and(eventFilters(range), isNotNull(usageEvents.orgId)))
    .groupBy(usageEvents.orgId)
    .orderBy(desc(sql`count(*)`));
  return rows.flatMap((r) => (r.orgId ? [{ ...r, orgId: r.orgId }] : []));
}

export type AiUsageGroup = 'feature' | 'model' | 'tier' | 'teacher' | 'org' | 'day';

/** AI calls, tokens and cost grouped by a dimension. */
export async function aiUsageSummary(
  range: UsageRange,
  groupBy: AiUsageGroup,
  filter: { orgId?: string; teacherId?: string } = {},
  db: Db = getDb(),
): Promise<{ key: string; calls: number; errors: number; totalTokens: number; costMicroUsd: number }[]> {
  const tz = range.timeZone ?? DEFAULT_TIME_ZONE;
  const keyExpr: SQL<string | null> =
    groupBy === 'feature'
      ? sql`${aiUsage.feature}`
      : groupBy === 'model'
        ? sql`${aiUsage.model}`
        : groupBy === 'tier'
          ? sql`${aiUsage.tier}`
          : groupBy === 'teacher'
            ? sql`${aiUsage.teacherId}`
            : groupBy === 'org'
              ? sql`${aiUsage.orgId}`
              : sql`to_char(date_trunc('day', ${aiUsage.createdAt} at time zone ${tz}), 'YYYY-MM-DD')`;
  const conds: (SQL | undefined)[] = [
    gte(aiUsage.createdAt, range.from),
    lt(aiUsage.createdAt, range.to),
    filter.orgId ? eq(aiUsage.orgId, filter.orgId) : undefined,
    filter.teacherId ? eq(aiUsage.teacherId, filter.teacherId) : undefined,
  ];
  const rows = await db
    .select({
      key: keyExpr,
      calls: sql<number>`count(*)::int`,
      errors: sql<number>`count(*) filter (where ${aiUsage.status} = 'error')::int`,
      totalTokens: sql<number>`coalesce(sum(${aiUsage.totalTokens}), 0)::int`,
      costMicroUsd: sql<number>`coalesce(sum(${aiUsage.costMicroUsd}), 0)::bigint`,
    })
    .from(aiUsage)
    .where(and(...conds.filter((c): c is SQL => c !== undefined)))
    .groupBy(sql`1`)
    .orderBy(sql`1`);
  return rows.flatMap((r) =>
    r.key === null ? [] : [{ ...r, key: r.key, costMicroUsd: Number(r.costMicroUsd) }],
  );
}
