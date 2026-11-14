import 'server-only';
import { and, desc, eq, gte, inArray, isNotNull, lt, sql, type SQL } from 'drizzle-orm';
import {
  aiUsage,
  batches,
  batchTeachers,
  enrollments,
  memberships,
  organizations,
  sessions,
  students,
  teacherFeatures,
  teacherProfiles,
  usageEvents,
  users,
} from '@/db/schema';
import { getDb, type Db } from '@/lib/db';
import { aiUsageSummary, dailyActiveUsers, eventsByFeature } from '@/lib/usage/query';
import { FEATURE_CATALOG } from '@/lib/features/catalog';
import { isFeatureKey, type FeatureKey } from '@/lib/features/keys';
import { USAGE_EVENTS } from '../constants';
import { dayKeys, type ResolvedRange } from '../range';
import type { UsageFilter } from '../schemas';
import { activeTeacherIds } from './people';
import { monthlyPriceFor } from './pricing';
import { num, queryRows } from './sql';

/**
 * Usage dashboard aggregations. Everything is computed in SQL over a half-open [from, to) range; per-teacher lists
 * are paginated. "Active" always means "did something that recorded a usage event" in the range.
 */

// ---------------------------------------------------------------- per-teacher table

export interface TeacherUsageRow {
  userId: string;
  name: string;
  email: string;
  /** Distinct roster students actively enrolled in the teacher's batches (now). */
  students: number;
  /** Distinct students with at least one usage event attributed to the teacher in the range. */
  activeStudents: number;
  /** Classes the teacher scheduled in the range (not cancelled). */
  classes: number;
  /** `recording.completed` events in the range. */
  classesRecorded: number;
  /** Sum of `recording.completed` quantities (minutes). */
  recordingMinutes: number;
  aiTokens: number;
  aiCostMicroUsd: number;
  /** Features the teacher selected (switched-off ones included). */
  featuresSelected: number;
  monthlyPricePaise: number;
  lastActiveAt: Date | null;
}

export interface TeacherUsageTotals {
  teachers: number;
  students: number;
  activeStudents: number;
  classes: number;
  classesRecorded: number;
  recordingMinutes: number;
  aiTokens: number;
  aiCostMicroUsd: number;
}

const SORT_SQL: Record<UsageFilter['sort'], string> = {
  name: 'u.name',
  students: 'students',
  activeStudents: 'active_students',
  classes: 'classes',
  minutes: 'recording_minutes',
  aiCost: 'ai_cost',
  price: 'features_paise',
};

/** A timestamptz parameter that works on both drivers. */
function ts(d: Date): SQL {
  return sql`${d.toISOString()}::timestamptz`;
}

function escapeLike(q: string): string {
  return `%${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
}

export async function teacherUsage(
  range: ResolvedRange,
  filter: Pick<UsageFilter, 'org' | 'q' | 'sort' | 'dir' | 'teacher'> & { limit: number; offset: number },
  db: Db = getDb(),
): Promise<{ rows: TeacherUsageRow[]; total: number; totals: TeacherUsageTotals }> {
  const org = filter.org ?? null;
  const evOrg = org ? sql`and ue.org_id = ${org}` : sql``;
  const aiOrg = org ? sql`and au.org_id = ${org}` : sql``;
  const clsOrg = org ? sql`and c.org_id = ${org}` : sql``;
  const btOrg = org ? sql`and bt.org_id = ${org}` : sql``;
  const teacherScope = org
    ? sql`and exists (select 1 from memberships m where m.user_id = t.id and m.org_id = ${org} and m.role = 'teacher')`
    : sql``;
  const search = filter.q
    ? sql`and (u.name ilike ${escapeLike(filter.q)} or u.email ilike ${escapeLike(filter.q)})`
    : sql``;
  const only = filter.teacher ? sql`and u.id = ${filter.teacher}` : sql``;
  const order = sql.raw(`${SORT_SQL[filter.sort]} ${filter.dir === 'asc' ? 'asc' : 'desc'} nulls last`);
  const recorded = USAGE_EVENTS.classRecorded;

  const rows = await queryRows<Record<string, unknown>>(
    db,
    sql`
    with t as (${activeTeacherIds(db)}),
    st as (
      select bt.user_id as teacher_id, count(distinct e.student_id)::int as n
        from enrollments e join batch_teachers bt on bt.batch_id = e.batch_id
       where e.status = 'active' ${btOrg}
       group by bt.user_id),
    ev as (
      select ue.teacher_id,
             count(distinct ue.user_id) filter (where ue.role = 'student')::int as active_students,
             count(*) filter (where ue.event = ${recorded})::int as recorded,
             coalesce(sum(ue.quantity) filter (where ue.event = ${recorded}), 0)::bigint as minutes,
             max(ue.created_at) as last_active
        from usage_events ue
       where ue.created_at >= ${ts(range.from)} and ue.created_at < ${ts(range.to)} and ue.teacher_id is not null ${evOrg}
       group by ue.teacher_id),
    cls as (
      select c.teacher_id, count(*)::int as n from classes c
       where c.starts_at >= ${ts(range.from)} and c.starts_at < ${ts(range.to)} and c.status <> 'cancelled' ${clsOrg}
       group by c.teacher_id),
    ai as (
      select au.teacher_id, coalesce(sum(au.total_tokens), 0)::bigint as tokens,
             coalesce(sum(au.cost_micro_usd), 0)::bigint as cost
        from ai_usage au
       where au.created_at >= ${ts(range.from)} and au.created_at < ${ts(range.to)} and au.teacher_id is not null ${aiOrg}
       group by au.teacher_id),
    tf as (
      select tf.user_id, count(*)::int as selected,
             coalesce(sum(pf.monthly_price_paise) filter (where pf.status <> 'off'), 0)::bigint as features_paise
        from teacher_features tf left join platform_features pf on pf.key = tf.feature_key
       group by tf.user_id),
    base as (
      select u.id, u.name, u.email,
             coalesce(st.n, 0) as students,
             coalesce(ev.active_students, 0) as active_students,
             coalesce(cls.n, 0) as classes,
             coalesce(ev.recorded, 0) as classes_recorded,
             coalesce(ev.minutes, 0) as recording_minutes,
             coalesce(ai.tokens, 0) as ai_tokens,
             coalesce(ai.cost, 0) as ai_cost,
             coalesce(tf.selected, 0) as features_selected,
             coalesce(tf.features_paise, 0) as features_paise,
             ev.last_active
        from t join users u on u.id = t.id
        left join st on st.teacher_id = t.id
        left join ev on ev.teacher_id = t.id
        left join cls on cls.teacher_id = t.id
        left join ai on ai.teacher_id = t.id
        left join tf on tf.user_id = t.id
       where true ${teacherScope} ${search} ${only})
    select u.*,
           count(*) over ()::int as total,
           sum(students) over () as sum_students,
           sum(active_students) over () as sum_active_students,
           sum(classes) over () as sum_classes,
           sum(classes_recorded) over () as sum_classes_recorded,
           sum(recording_minutes) over () as sum_recording_minutes,
           sum(ai_tokens) over () as sum_ai_tokens,
           sum(ai_cost) over () as sum_ai_cost
      from base u
     order by ${order}, u.name asc
     limit ${filter.limit} offset ${filter.offset}`,
  );

  const prices = await monthlyPriceFor(
    rows.map((r) => String(r.id)),
    db,
  );
  const first = rows[0];
  return {
    total: num(first?.total),
    totals: {
      teachers: num(first?.total),
      students: num(first?.sum_students),
      activeStudents: num(first?.sum_active_students),
      classes: num(first?.sum_classes),
      classesRecorded: num(first?.sum_classes_recorded),
      recordingMinutes: num(first?.sum_recording_minutes),
      aiTokens: num(first?.sum_ai_tokens),
      aiCostMicroUsd: num(first?.sum_ai_cost),
    },
    rows: rows.map((r) => ({
      userId: String(r.id),
      name: String(r.name),
      email: String(r.email),
      students: num(r.students),
      activeStudents: num(r.active_students),
      classes: num(r.classes),
      classesRecorded: num(r.classes_recorded),
      recordingMinutes: num(r.recording_minutes),
      aiTokens: num(r.ai_tokens),
      aiCostMicroUsd: num(r.ai_cost),
      featuresSelected: num(r.features_selected),
      monthlyPricePaise: prices.get(String(r.id)) ?? 0,
      lastActiveAt: toDateOrNull(r.last_active),
    })),
  };
}

/** AI cost by (teacher, feature) for a set of teachers (CSV columns). */
export async function aiCostByTeacherFeature(
  range: ResolvedRange,
  teacherIds: string[],
  orgId: string | null,
  db: Db = getDb(),
): Promise<Map<string, Map<string, number>>> {
  const out = new Map<string, Map<string, number>>();
  if (!teacherIds.length) return out;
  const rows = await db
    .select({
      teacherId: aiUsage.teacherId,
      feature: aiUsage.feature,
      cost: sql<string>`coalesce(sum(${aiUsage.costMicroUsd}), 0)`,
    })
    .from(aiUsage)
    .where(
      and(
        gte(aiUsage.createdAt, range.from),
        lt(aiUsage.createdAt, range.to),
        inArray(aiUsage.teacherId, teacherIds),
        orgId ? eq(aiUsage.orgId, orgId) : undefined,
      ),
    )
    .groupBy(aiUsage.teacherId, aiUsage.feature);
  for (const r of rows) {
    if (!r.teacherId) continue;
    const m = out.get(r.teacherId) ?? new Map<string, number>();
    m.set(r.feature, Number(r.cost));
    out.set(r.teacherId, m);
  }
  return out;
}

// ---------------------------------------------------------------- overview

export interface OverviewData {
  activeTeachers7d: number;
  activeTeachers30d: number;
  activeTeachersPrev30d: number;
  activeStudents7d: number;
  activeStudents30d: number;
  activeStudentsPrev30d: number;
  classesRecorded30d: number;
  recordingMinutes30d: number;
  aiSpendMonthMicroUsd: number;
  aiCallsMonth: number;
  aiErrorsMonth: number;
  dau: { day: string; teachers: number; students: number }[];
  aiCostByDay: { day: string; costMicroUsd: number }[];
  topFeatures: { key: FeatureKey; name: string; events: number }[];
}

async function distinctActive(db: Db, role: 'teacher' | 'student', from: Date, to: Date): Promise<number> {
  const [r] = await db
    .select({ n: sql<number>`count(distinct ${usageEvents.userId})::int` })
    .from(usageEvents)
    .where(
      and(
        eq(usageEvents.role, role),
        isNotNull(usageEvents.userId),
        gte(usageEvents.createdAt, from),
        lt(usageEvents.createdAt, to),
      ),
    );
  return r?.n ?? 0;
}

export async function overview(
  last30: ResolvedRange,
  last7: ResolvedRange,
  month: ResolvedRange,
  db: Db = getDb(),
): Promise<OverviewData> {
  const prevFrom = new Date(last30.from.getTime() - (last30.to.getTime() - last30.from.getTime()));
  const [t7, t30, tPrev, s7, s30, sPrev, rec, aiMonth, dauT, dauS, aiDays, byFeature] = await Promise.all([
    distinctActive(db, 'teacher', last7.from, last7.to),
    distinctActive(db, 'teacher', last30.from, last30.to),
    distinctActive(db, 'teacher', prevFrom, last30.from),
    distinctActive(db, 'student', last7.from, last7.to),
    distinctActive(db, 'student', last30.from, last30.to),
    distinctActive(db, 'student', prevFrom, last30.from),
    db
      .select({
        n: sql<number>`count(*)::int`,
        minutes: sql<string>`coalesce(sum(${usageEvents.quantity}), 0)`,
      })
      .from(usageEvents)
      .where(
        and(
          eq(usageEvents.event, USAGE_EVENTS.classRecorded),
          gte(usageEvents.createdAt, last30.from),
          lt(usageEvents.createdAt, last30.to),
        ),
      ),
    aiUsageSummary(month, 'tier', {}, db),
    dailyActiveUsers(last30, 'teacher', {}, db),
    dailyActiveUsers(last30, 'student', {}, db),
    aiUsageSummary(last30, 'day', {}, db),
    eventsByFeature(last30, {}, db),
  ]);
  const tMap = new Map(dauT.map((d) => [d.day, d.count]));
  const sMap = new Map(dauS.map((d) => [d.day, d.count]));
  const aMap = new Map(aiDays.map((d) => [d.key, d.costMicroUsd]));
  const days = dayKeys(last30);
  return {
    activeTeachers7d: t7,
    activeTeachers30d: t30,
    activeTeachersPrev30d: tPrev,
    activeStudents7d: s7,
    activeStudents30d: s30,
    activeStudentsPrev30d: sPrev,
    classesRecorded30d: rec[0]?.n ?? 0,
    recordingMinutes30d: Number(rec[0]?.minutes ?? 0),
    aiSpendMonthMicroUsd: aiMonth.reduce((s, r) => s + r.costMicroUsd, 0),
    aiCallsMonth: aiMonth.reduce((s, r) => s + r.calls, 0),
    aiErrorsMonth: aiMonth.reduce((s, r) => s + r.errors, 0),
    dau: days.map((day) => ({ day, teachers: tMap.get(day) ?? 0, students: sMap.get(day) ?? 0 })),
    aiCostByDay: days.map((day) => ({ day, costMicroUsd: aMap.get(day) ?? 0 })),
    topFeatures: byFeature
      .flatMap((f) => (f.feature && isFeatureKey(f.feature) ? [{ key: f.feature, events: f.events }] : []))
      .slice(0, 8)
      .map((f) => ({ ...f, name: FEATURE_CATALOG[f.key].name })),
  };
}

// ---------------------------------------------------------------- AI breakdowns (usage page)

export async function aiBreakdown(
  range: ResolvedRange,
  filter: { orgId?: string; teacherId?: string },
  db: Db = getDb(),
) {
  const [byFeature, byModel] = await Promise.all([
    aiUsageSummary(range, 'feature', filter, db),
    aiUsageSummary(range, 'model', filter, db),
  ]);
  const sort = <T extends { costMicroUsd: number }>(rows: T[]) =>
    [...rows].sort((a, b) => b.costMicroUsd - a.costMicroUsd);
  return { byFeature: sort(byFeature), byModel: sort(byModel) };
}

/** Feature adoption: active teachers who selected each feature. */
export async function featureAdoption(
  db: Db = getDb(),
): Promise<{ key: FeatureKey; name: string; teachers: number }[]> {
  const rows = await db
    .select({
      key: teacherFeatures.featureKey,
      n: sql<number>`count(distinct ${teacherFeatures.userId})::int`,
    })
    .from(teacherFeatures)
    .where(inArray(teacherFeatures.userId, activeTeacherIds(db)))
    .groupBy(teacherFeatures.featureKey)
    .orderBy(desc(sql`2`));
  return rows.flatMap((r) =>
    isFeatureKey(r.key) ? [{ key: r.key, name: FEATURE_CATALOG[r.key].name, teachers: r.n }] : [],
  );
}

// ---------------------------------------------------------------- teacher drill-down

export interface TeacherProfileSummary {
  userId: string;
  name: string;
  email: string;
  disabled: boolean;
  aiTier: string | null;
  createdAt: Date;
  workspaces: { orgId: string; name: string; type: string; roles: string[] }[];
  features: FeatureKey[];
}

export async function teacherSummary(
  teacherId: string,
  db: Db = getDb(),
): Promise<TeacherProfileSummary | null> {
  const [u] = await db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      disabledAt: users.disabledAt,
      createdAt: users.createdAt,
      aiTier: teacherProfiles.aiTier,
    })
    .from(users)
    .leftJoin(teacherProfiles, eq(teacherProfiles.userId, users.id))
    .where(eq(users.id, teacherId))
    .limit(1);
  if (!u) return null;
  const [mems, feats] = await Promise.all([
    db
      .select({
        orgId: organizations.id,
        name: organizations.name,
        type: organizations.type,
        role: memberships.role,
      })
      .from(memberships)
      .innerJoin(organizations, eq(organizations.id, memberships.orgId))
      .where(eq(memberships.userId, teacherId))
      .orderBy(organizations.type, organizations.name),
    db
      .select({ key: teacherFeatures.featureKey })
      .from(teacherFeatures)
      .where(eq(teacherFeatures.userId, teacherId)),
  ]);
  const ws = new Map<string, TeacherProfileSummary['workspaces'][number]>();
  for (const m of mems) {
    const w = ws.get(m.orgId) ?? { orgId: m.orgId, name: m.name, type: m.type, roles: [] };
    w.roles.push(m.role);
    ws.set(m.orgId, w);
  }
  return {
    userId: u.id,
    name: u.name,
    email: u.email,
    disabled: u.disabledAt !== null,
    aiTier: u.aiTier ?? null,
    createdAt: u.createdAt,
    workspaces: [...ws.values()],
    features: feats.map((f) => f.key).filter(isFeatureKey),
  };
}

export interface StudentActivityRow {
  studentId: string;
  userId: string | null;
  name: string;
  email: string;
  batches: string[];
  signIns: number;
  events: number;
  quizzes: number;
  submissions: number;
  questions: number;
  classesAttended: number;
  minutesInClass: number;
  lastActiveAt: Date | null;
}

/** Every student in the teacher's batches with their activity in the range (paginated). */
export async function teacherStudents(
  teacherId: string,
  range: ResolvedRange,
  opts: { orgId?: string | null; limit: number; offset: number },
  db: Db = getDb(),
): Promise<{ rows: StudentActivityRow[]; total: number }> {
  const btOrg = opts.orgId ? sql`and bt.org_id = ${opts.orgId}` : sql``;
  const rows = await queryRows<Record<string, unknown>>(
    db,
    sql`
    with roster as (
      select s.id as student_id, s.user_id, s.name, s.email,
             array_agg(distinct b.name order by b.name) as batch_names
        from ${batchTeachers} bt
        join ${enrollments} e on e.batch_id = bt.batch_id and e.status = 'active'
        join ${students} s on s.id = e.student_id
        join ${batches} b on b.id = bt.batch_id
       where bt.user_id = ${teacherId} ${btOrg}
       group by s.id, s.user_id, s.name, s.email),
    ev as (
      select ue.user_id,
             count(*)::int as events,
             count(*) filter (where ue.event = ${USAGE_EVENTS.quizSubmitted})::int as quizzes,
             count(*) filter (where ue.event = ${USAGE_EVENTS.assignmentSubmitted})::int as submissions,
             count(*) filter (where ue.event = ${USAGE_EVENTS.questionAsked})::int as questions,
             count(*) filter (where ue.event = ${USAGE_EVENTS.attended})::int as attended,
             coalesce(sum(ue.quantity) filter (where ue.event = ${USAGE_EVENTS.attended}), 0)::int as minutes,
             max(ue.created_at) as last_active
        from ${usageEvents} ue
       where ue.teacher_id = ${teacherId} and ue.role = 'student'
         and ue.created_at >= ${ts(range.from)} and ue.created_at < ${ts(range.to)}
       group by ue.user_id),
    si as (
      select se.user_id, count(*)::int as n from ${sessions} se
       where se.created_at >= ${ts(range.from)} and se.created_at < ${ts(range.to)}
         and se.user_id in (select user_id from roster where user_id is not null)
       group by se.user_id)
    select r.*, coalesce(ev.events, 0) as events, coalesce(ev.quizzes, 0) as quizzes,
           coalesce(ev.submissions, 0) as submissions, coalesce(ev.questions, 0) as questions,
           coalesce(ev.attended, 0) as attended, coalesce(ev.minutes, 0) as minutes,
           coalesce(si.n, 0) as sign_ins, ev.last_active,
           count(*) over ()::int as total
      from roster r
      left join ev on ev.user_id = r.user_id
      left join si on si.user_id = r.user_id
     order by coalesce(ev.events, 0) desc, r.name asc
     limit ${opts.limit} offset ${opts.offset}`,
  );
  return {
    total: num(rows[0]?.total),
    rows: rows.map((r) => ({
      studentId: String(r.student_id),
      userId: r.user_id ? String(r.user_id) : null,
      name: String(r.name),
      email: String(r.email),
      batches: Array.isArray(r.batch_names) ? r.batch_names.map(String) : parsePgArray(r.batch_names),
      signIns: num(r.sign_ins),
      events: num(r.events),
      quizzes: num(r.quizzes),
      submissions: num(r.submissions),
      questions: num(r.questions),
      classesAttended: num(r.attended),
      minutesInClass: num(r.minutes),
      lastActiveAt: toDateOrNull(r.last_active),
    })),
  };
}

function parsePgArray(v: unknown): string[] {
  if (typeof v !== 'string') return [];
  const inner = v.replace(/^\{|\}$/g, '');
  if (!inner) return [];
  return inner.split(',').map((s) => s.replace(/^"|"$/g, '').replace(/\\"/g, '"'));
}

export function toDateOrNull(v: unknown): Date | null {
  if (v instanceof Date) return v;
  if (typeof v === 'string' || typeof v === 'number') {
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

/** Events per day per feature for one teacher (their own and their students'), top features only. */
export async function teacherFeatureTimeline(
  teacherId: string,
  range: ResolvedRange,
  orgId: string | null,
  db: Db = getDb(),
): Promise<{ days: string[]; series: { key: FeatureKey; name: string; values: number[]; total: number }[] }> {
  const conds: (SQL | undefined)[] = [
    eq(usageEvents.teacherId, teacherId),
    isNotNull(usageEvents.feature),
    gte(usageEvents.createdAt, range.from),
    lt(usageEvents.createdAt, range.to),
    orgId ? eq(usageEvents.orgId, orgId) : undefined,
  ];
  const day = sql<string>`to_char(date_trunc('day', ${usageEvents.createdAt} at time zone ${range.timeZone}), 'YYYY-MM-DD')`;
  const rows = await db
    .select({ day, feature: usageEvents.feature, n: sql<number>`count(*)::int` })
    .from(usageEvents)
    .where(and(...conds))
    .groupBy(sql`1`, usageEvents.feature);
  const days = dayKeys(range);
  const index = new Map(days.map((d, i) => [d, i]));
  const byFeature = new Map<FeatureKey, number[]>();
  for (const r of rows) {
    if (!r.feature || !isFeatureKey(r.feature)) continue;
    const i = index.get(r.day);
    if (i === undefined) continue;
    const arr = byFeature.get(r.feature) ?? new Array<number>(days.length).fill(0);
    arr[i] = (arr[i] ?? 0) + r.n;
    byFeature.set(r.feature, arr);
  }
  const series = [...byFeature.entries()]
    .map(([key, values]) => ({
      key,
      name: FEATURE_CATALOG[key].name,
      values,
      total: values.reduce((s, v) => s + v, 0),
    }))
    .sort((a, b) => b.total - a.total);
  return { days, series };
}

/** Institutes for the usage filter. */
export async function instituteOptions(db: Db = getDb()) {
  return db
    .select({ id: organizations.id, name: organizations.name })
    .from(organizations)
    .where(eq(organizations.type, 'institute'))
    .orderBy(organizations.name)
    .limit(500);
}
