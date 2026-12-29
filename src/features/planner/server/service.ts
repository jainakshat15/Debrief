import 'server-only';
import { and, asc, desc, eq, inArray, isNull } from 'drizzle-orm';
import {
  chapters,
  planItems,
  plans,
  subjects,
  teacherHolidays,
  topics,
  type PlanSettings,
} from '@/db/schema';
import {
  announcePreparedClasses,
  batchNameMap,
  insertPreparedClasses,
  prepareClass,
  slotsBetween,
  type PreparedClass,
} from '@/features/scheduling';
import { ai, registerAiFixture } from '@/lib/ai';
import type { TeacherContext } from '@/lib/context';
import { getDb, withTransaction } from '@/lib/db';
import { addDays, fromZonedDateTime, toDateKey } from '@/lib/dates';
import { getEnv } from '@/lib/env';
import { isAppError, notFound, validation } from '@/lib/errors';
import { isEnabled, requireAiHelpers, requireFeature } from '@/lib/features';
import { track } from '@/lib/usage';
import { checkRows, distributeTopics } from '../lib/distribute';
import { initialPlatform } from '../lib/platform';
import {
  aiPlanSchema,
  checkRowsSchema,
  fillFromChapterSchema,
  holidaySchema,
  savePlanSchema,
  schedulePlanSchema,
  type FillFromChapterInput,
  type SavePlanInput,
  type SchedulePlanInput,
} from '../schemas';
import type { Holiday, PlanRow, PlanSummary, RowCheck } from '../types';
import { assertPlanMaterial, materialTitles, shareRowMaterial } from './material';

// ---------------------------------------------------------------- holidays

export async function listHolidays(ctx: TeacherContext): Promise<Holiday[]> {
  requireFeature(ctx, 'planner');
  const rows = await getDb()
    .select({ date: teacherHolidays.date, label: teacherHolidays.label })
    .from(teacherHolidays)
    .where(and(eq(teacherHolidays.orgId, ctx.orgId), eq(teacherHolidays.teacherId, ctx.userId)))
    .orderBy(asc(teacherHolidays.date));
  return rows;
}

export async function addHoliday(ctx: TeacherContext, raw: Holiday) {
  requireFeature(ctx, 'planner');
  const input = holidaySchema.parse(raw);
  await getDb()
    .insert(teacherHolidays)
    .values({ orgId: ctx.orgId, teacherId: ctx.userId, date: input.date, label: input.label })
    .onConflictDoUpdate({
      target: [teacherHolidays.orgId, teacherHolidays.teacherId, teacherHolidays.date],
      set: { label: input.label },
    });
  return input;
}

export async function removeHoliday(ctx: TeacherContext, date: string) {
  requireFeature(ctx, 'planner');
  await getDb()
    .delete(teacherHolidays)
    .where(
      and(
        eq(teacherHolidays.orgId, ctx.orgId),
        eq(teacherHolidays.teacherId, ctx.userId),
        eq(teacherHolidays.date, date),
      ),
    );
  return { date };
}

// ---------------------------------------------------------------- checks

/** Checks rows (missing fields, past, holidays, clashes with classes and with each other). */
export async function checkPlanRows(ctx: TeacherContext, rows: PlanRow[]): Promise<RowCheck[]> {
  requireFeature(ctx, 'planner');
  const parsed = checkRowsSchema.parse({ rows }).rows as PlanRow[];
  const dated = parsed.filter((r) => r.date && r.time && !r.classId);
  const holidays = new Map((await listHolidays(ctx)).map((h) => [h.date, h.label]));
  if (dated.length === 0)
    return checkRows(parsed, { teacherId: ctx.userId, timeZone: ctx.timeZone, existing: [], holidays });
  const starts = dated.map((r) => fromZonedDateTime(r.date ?? '', r.time ?? '00:00', ctx.timeZone).getTime());
  const db = getDb();
  const existing = await slotsBetween(
    ctx.orgId,
    new Date(Math.min(...starts)),
    new Date(Math.max(...starts) + 8 * 3600_000),
    parsed.flatMap((r) => (r.classId ? [r.classId] : [])),
    db,
  );
  return checkRows(parsed, {
    teacherId: ctx.userId,
    timeZone: ctx.timeZone,
    existing,
    holidays,
    batchNames: await batchNameMap(ctx.orgId, db),
  });
}

// ---------------------------------------------------------------- propose

export const PLANNER_SUGGEST_TASK = 'planner.suggest_plan';

let offlineFixture = false;
function ensureOfflineFixture() {
  const env = getEnv();
  if (offlineFixture || env.ai.provider !== 'fake' || env.isTest) return;
  offlineFixture = true;
  // Offline (fake AI): one session per topic, plus a revision class at the end.
  registerAiFixture(PLANNER_SUGGEST_TASK, (req) => {
    const prompt = req.messages.map((m) => m.content).join('\n');
    const names = [...prompt.matchAll(/^(\d+)\. (.*)$/gm)].map((m) => ({
      i: Number(m[1]) - 1,
      name: m[2] ?? '',
    }));
    return {
      object: {
        sessions: [
          ...names.map((n) => ({ title: n.name, topicIndex: n.i })),
          { title: 'Revision and practice', topicIndex: -1 },
        ],
      },
    };
  });
}

/**
 * Proposes rows for a chapter: one per topic on the chosen weekdays from the start date, skipping holidays and days
 * the same batches already have a row in this plan. With `useAi`, the model orders/groups topics and may add
 * revision or practice sessions. Returns the rows and their checks; nothing is saved.
 */
export async function proposePlan(ctx: TeacherContext, raw: FillFromChapterInput) {
  requireFeature(ctx, 'planner');
  const input = fillFromChapterSchema.parse(raw);
  const db = getDb();
  const [chapter] = await db
    .select({ id: chapters.id, name: chapters.name, subjectId: chapters.subjectId })
    .from(chapters)
    .where(and(eq(chapters.id, input.chapterId), eq(chapters.orgId, ctx.orgId), isNull(chapters.archivedAt)))
    .limit(1);
  if (!chapter || chapter.subjectId !== input.subjectId)
    throw validation({ chapterId: ['Pick a chapter of this subject.'] });
  const [subject] = await db
    .select({ name: subjects.name })
    .from(subjects)
    .where(and(eq(subjects.id, input.subjectId), eq(subjects.orgId, ctx.orgId)))
    .limit(1);
  let topicRows = await db
    .select({ id: topics.id, name: topics.name })
    .from(topics)
    .where(and(eq(topics.chapterId, chapter.id), eq(topics.orgId, ctx.orgId), isNull(topics.archivedAt)))
    .orderBy(asc(topics.position));
  if (input.topicIds.length) topicRows = topicRows.filter((t) => input.topicIds.includes(t.id));
  if (topicRows.length === 0)
    throw validation({ chapterId: ['This chapter has no topics yet. Add them on the Syllabus page.'] });

  let sessions: { id: string | null; name: string; chapterId: string | null; subjectId: string | null }[] =
    topicRows.map((t) => ({
      id: t.id,
      name: t.name,
      chapterId: chapter.id,
      subjectId: input.subjectId,
    }));
  if (input.useAi) {
    requireFeature(ctx, 'syllabus');
    requireAiHelpers(ctx);
    ensureOfflineFixture();
    const result = await ai.generateObject({
      feature: 'planner',
      task: PLANNER_SUGGEST_TASK,
      caller: ctx,
      schema: aiPlanSchema,
      schemaName: 'class_plan',
      temperature: 0.3,
      system:
        'You plan a sequence of live classes for a teacher. Keep the syllabus order unless a different order clearly helps. ' +
        'One main topic per class; merge two very small topics only when it helps; add a revision or practice class where useful (topicIndex -1). ' +
        'Titles are short and plain.',
      prompt: [
        `Subject: ${subject?.name ?? ''}`,
        `Chapter: ${chapter.name}`,
        `Class length: ${input.durationMin} minutes, ${input.weekdays.length} classes a week.`,
        input.pace ? `Teacher's notes on pace: ${input.pace}` : '',
        'Topics:',
        ...topicRows.map((t, i) => `${i + 1}. ${t.name}`),
      ]
        .filter(Boolean)
        .join('\n'),
    });
    sessions = result.object.sessions.slice(0, 60).map((s) => {
      const t = s.topicIndex >= 0 ? topicRows[s.topicIndex] : undefined;
      return { id: t?.id ?? null, name: s.title, chapterId: chapter.id, subjectId: input.subjectId };
    });
  }

  const holidays = new Map((await listHolidays(ctx)).map((h) => [h.date, h.label]));
  const taken = new Set(
    input.existingRows
      .filter((r) => r.date && r.batchIds.some((b) => input.batchIds.includes(b)))
      .flatMap((r) => (r.date ? [r.date] : [])),
  );
  const rows = distributeTopics({
    startDate: input.startDate,
    weekdays: input.weekdays,
    time: input.time,
    durationMin: input.durationMin,
    topics: sessions,
    batchIds: input.batchIds,
    holidays: new Set(holidays.keys()),
    taken,
  });
  await track(ctx, 'planner.plan_proposed', { rows: rows.length, ai: input.useAi });
  const all = [...(input.existingRows as PlanRow[]), ...rows];
  const checks = await checkPlanRows(ctx, all);
  return { rows, checks, settings: { ...input, existingRows: undefined } };
}

// ---------------------------------------------------------------- plans

function toRow(r: typeof planItems.$inferSelect): PlanRow {
  return {
    id: r.id,
    key: r.id,
    title: r.title,
    subjectId: r.subjectId,
    chapterId: r.chapterId,
    topicId: r.topicId,
    date: r.date,
    time: r.time,
    durationMin: r.durationMin,
    batchIds: r.batchIds,
    studentIds: r.studentIds,
    note: r.note,
    materialItemId: r.contentItemId,
    classId: r.classId,
  };
}

async function loadPlan(ctx: TeacherContext, planId: string) {
  const [plan] = await getDb()
    .select()
    .from(plans)
    .where(
      and(
        eq(plans.id, planId),
        eq(plans.orgId, ctx.orgId),
        eq(plans.teacherId, ctx.userId),
        isNull(plans.archivedAt),
      ),
    )
    .limit(1);
  if (!plan) throw notFound('Plan');
  return plan;
}

export async function listPlans(ctx: TeacherContext): Promise<PlanSummary[]> {
  requireFeature(ctx, 'planner');
  const db = getDb();
  const rows = await db
    .select()
    .from(plans)
    .where(and(eq(plans.orgId, ctx.orgId), eq(plans.teacherId, ctx.userId), isNull(plans.archivedAt)))
    .orderBy(desc(plans.updatedAt));
  if (rows.length === 0) return [];
  const items = await db
    .select({ planId: planItems.planId, date: planItems.date, classId: planItems.classId })
    .from(planItems)
    .where(
      inArray(
        planItems.planId,
        rows.map((p) => p.id),
      ),
    );
  return rows.map((p) => {
    const mine = items.filter((i) => i.planId === p.id);
    const dates = mine.flatMap((i) => (i.date ? [i.date] : [])).sort();
    return {
      id: p.id,
      name: p.name,
      rows: mine.length,
      scheduled: mine.filter((i) => i.classId).length,
      updatedAt: p.updatedAt.toISOString(),
      firstDate: dates[0] ?? null,
      lastDate: dates[dates.length - 1] ?? null,
    };
  });
}

export async function getPlan(ctx: TeacherContext, planId: string) {
  requireFeature(ctx, 'planner');
  const plan = await loadPlan(ctx, planId);
  const items = await getDb()
    .select()
    .from(planItems)
    .where(and(eq(planItems.planId, plan.id), eq(planItems.orgId, ctx.orgId)))
    .orderBy(asc(planItems.position));
  const rows = items.map(toRow);
  return {
    id: plan.id,
    name: plan.name,
    meetingPlatform: initialPlatform(plan.meetingPlatform, plan.meetingUrl),
    meetingUrl: plan.meetingUrl,
    settings: plan.settings,
    rows,
    /** Titles of the attached materials (empty when `content_library` is off; the links are kept). */
    materials: await materialTitles(
      ctx,
      rows.flatMap((r) => (r.materialItemId ? [r.materialItemId] : [])),
    ),
  };
}

/** Saves a draft plan (create or replace its unscheduled rows). Scheduled rows are kept as they are. */
export async function savePlan(ctx: TeacherContext, raw: SavePlanInput, settings?: PlanSettings | null) {
  requireFeature(ctx, 'planner');
  const input = savePlanSchema.parse(raw);
  const materialOn = isEnabled(ctx, 'content_library');
  if (materialOn) {
    await assertPlanMaterial(
      ctx,
      input.rows.flatMap((r) => (!r.classId && r.materialItemId ? [r.materialItemId] : [])),
    );
  }
  const platform = input.meetingPlatform ? { meetingPlatform: input.meetingPlatform } : {};
  // Ownership first, outside the transaction (one connection with PGlite).
  if (input.planId) await loadPlan(ctx, input.planId);
  const planId = await withTransaction(async (tx) => {
    let id = input.planId;
    let existingIds = new Set<string>();
    if (id) {
      await tx
        .update(plans)
        .set({
          name: input.name,
          meetingUrl: input.meetingUrl || null,
          ...platform,
          ...(settings ? { settings } : {}),
        })
        .where(and(eq(plans.id, id), eq(plans.orgId, ctx.orgId)));
      const current = await tx
        .select({ id: planItems.id, classId: planItems.classId })
        .from(planItems)
        .where(eq(planItems.planId, id));
      existingIds = new Set(current.filter((r) => !r.classId).map((r) => r.id));
      const keep = new Set(input.rows.flatMap((r) => (r.id ? [r.id] : [])));
      const drop = [...existingIds].filter((x) => !keep.has(x));
      if (drop.length)
        await tx.delete(planItems).where(and(eq(planItems.planId, id), inArray(planItems.id, drop)));
    } else {
      const [row] = await tx
        .insert(plans)
        .values({
          orgId: ctx.orgId,
          teacherId: ctx.userId,
          name: input.name,
          meetingUrl: input.meetingUrl || null,
          ...platform,
          timeZone: ctx.timeZone,
          settings: settings ?? null,
        })
        .returning({ id: plans.id });
      id = row?.id;
    }
    if (!id) throw new Error('plan insert failed');
    for (const [position, r] of input.rows.entries()) {
      if (r.classId) {
        // Scheduled rows only keep their place in the table.
        if (r.id)
          await tx
            .update(planItems)
            .set({ position })
            .where(and(eq(planItems.id, r.id), eq(planItems.planId, id)));
        continue;
      }
      const values = {
        position,
        title: r.title,
        subjectId: r.subjectId,
        chapterId: r.chapterId,
        topicId: r.topicId,
        date: r.date,
        time: r.time,
        durationMin: r.durationMin,
        batchIds: r.batchIds,
        studentIds: r.studentIds,
        note: r.note,
        // Off means kept: without the content library the stored material link is left alone.
        ...(materialOn ? { contentItemId: r.materialItemId ?? null } : {}),
      };
      if (r.id && existingIds.has(r.id))
        await tx
          .update(planItems)
          .set(values)
          .where(and(eq(planItems.id, r.id), eq(planItems.planId, id)));
      else await tx.insert(planItems).values({ ...values, planId: id, orgId: ctx.orgId });
    }
    return id;
  });
  await track(ctx, 'planner.plan_saved', { rows: input.rows.length });
  return getPlan(ctx, planId);
}

export async function archivePlan(ctx: TeacherContext, planId: string) {
  requireFeature(ctx, 'planner');
  const plan = await loadPlan(ctx, planId);
  await getDb()
    .update(plans)
    .set({ archivedAt: new Date() })
    .where(and(eq(plans.id, plan.id), eq(plans.orgId, ctx.orgId)));
  return { planId: plan.id };
}

export interface SchedulePlanResult {
  scheduled: number;
  skipped: { rowId: string; title: string; reason: string }[];
  classIds: string[];
  /** Rows whose pre-class material was shared with the new class. */
  materialsShared: number;
}

/**
 * Schedules the ready rows of a saved plan as real classes — all in one transaction (all or nothing) — then sends
 * invites. Rows with problems are skipped and stay editable.
 */
export async function schedulePlan(ctx: TeacherContext, raw: SchedulePlanInput): Promise<SchedulePlanResult> {
  requireFeature(ctx, 'planner');
  requireFeature(ctx, 'scheduling');
  const input = schedulePlanSchema.parse(raw);
  const plan = await getPlan(ctx, input.planId);
  const wanted = plan.rows.filter(
    (r) => !r.classId && (input.rowIds.length === 0 || (r.id && input.rowIds.includes(r.id))),
  );
  if (wanted.length === 0)
    throw validation({ rowIds: ['Nothing to schedule: every row is already scheduled.'] });
  const checks = new Map((await checkPlanRows(ctx, plan.rows)).map((c) => [c.key, c]));
  const skipped: SchedulePlanResult['skipped'] = [];
  const prepared: { row: PlanRow; p: PreparedClass }[] = [];
  for (const row of wanted) {
    const check = checks.get(row.key);
    const block = check?.problems.find((p) => p.severity === 'block');
    if (block || !row.date || !row.time) {
      skipped.push({
        rowId: row.key,
        title: row.title || 'Untitled',
        reason: block?.message ?? 'Pick a date and time.',
      });
      continue;
    }
    try {
      const p = await prepareClass(ctx, {
        title: row.title,
        description: row.note ?? undefined,
        batchIds: row.batchIds,
        studentIds: row.studentIds,
        subjectId: row.subjectId,
        chapterId: row.chapterId,
        topicIds: row.topicId ? [row.topicId] : [],
        date: row.date,
        time: row.time,
        durationMin: row.durationMin,
        meetingUrl: plan.meetingUrl ?? undefined,
        sendInvites: input.sendInvites,
      });
      prepared.push({ row, p });
    } catch (error) {
      if (!isAppError(error)) throw error;
      const field = error.fieldErrors ? Object.values(error.fieldErrors)[0]?.[0] : undefined;
      skipped.push({ rowId: row.key, title: row.title || 'Untitled', reason: field ?? error.message });
    }
  }
  const created = await withTransaction(async (tx) => {
    const out: { row: PlanRow; p: PreparedClass; classId: string }[] = [];
    for (const { row, p } of prepared) {
      // Double submit / two tabs: lock the plan row and skip it if another request scheduled it meanwhile.
      if (!row.id) continue;
      const [locked] = await tx
        .select({ classId: planItems.classId })
        .from(planItems)
        .where(and(eq(planItems.id, row.id), eq(planItems.orgId, ctx.orgId)))
        .for('update');
      if (!locked || locked.classId) continue;
      const { rows } = await insertPreparedClasses(tx, ctx, p, { planItemId: row.id });
      const classId = rows[0]?.id;
      if (!classId || !row.id) throw new Error('class insert failed');
      await tx
        .update(planItems)
        .set({ classId })
        .where(and(eq(planItems.id, row.id), eq(planItems.orgId, ctx.orgId)));
      out.push({ row, p, classId });
    }
    return out;
  });
  let materialsShared = 0;
  for (const c of created) {
    await announcePreparedClasses(ctx, c.p, [c.classId]);
    if (await shareRowMaterial(ctx, c.row, c.classId)) materialsShared += 1;
  }
  await track(ctx, 'planner.plan_scheduled', {
    scheduled: created.length,
    skipped: skipped.length,
    materialsShared,
  });
  return { scheduled: created.length, skipped, classIds: created.map((c) => c.classId), materialsShared };
}

/** Planned (unscheduled) plan rows in a window, for the calendar's dashed "planned" events. */
export async function plannedRowsBetween(ctx: TeacherContext, from: Date, to: Date) {
  if (!ctx.features.has('planner')) return [];
  const db = getDb();
  const rows = await db
    .select({ item: planItems, planName: plans.name })
    .from(planItems)
    .innerJoin(plans, eq(plans.id, planItems.planId))
    .where(
      and(
        eq(planItems.orgId, ctx.orgId),
        eq(plans.teacherId, ctx.userId),
        isNull(plans.archivedAt),
        isNull(planItems.classId),
      ),
    );
  const fromKey = toDateKey(addDays(from, -1), ctx.timeZone);
  const toKey = toDateKey(addDays(to, 1), ctx.timeZone);
  return rows
    .filter((r) => r.item.date && r.item.time && r.item.date >= fromKey && r.item.date <= toKey)
    .map((r) => ({
      id: r.item.id,
      planId: r.item.planId,
      planName: r.planName,
      title: r.item.title,
      startsAt: fromZonedDateTime(r.item.date ?? '', r.item.time ?? '00:00', ctx.timeZone),
      durationMin: r.item.durationMin,
      batchIds: r.item.batchIds,
    }));
}
