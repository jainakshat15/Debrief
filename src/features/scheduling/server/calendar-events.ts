import 'server-only';
import { getContributions, isModuleOn } from '@/features/registry';
import type { StudentContext, TeacherContext } from '@/lib/context';
import { requireFeature, studentFeaturesFor } from '@/lib/features';
import type { ModuleKey } from '@/lib/features/keys';
import type {
  CalendarEventsContribution,
  CalendarEventsQuery,
  ContributedCalendarEvent,
} from '@/lib/features/types';
import { errorForLog, logger } from '@/lib/logger';

/**
 * Extra calendar events contributed by other features (`calendarEvents` in their manifests, e.g. assignment
 * deadlines). Only effective features' contributions run. For students, each contributor only gets the (teacher,
 * workspace) pairs where its feature's student side is on, so a teacher who turned the feature off leaves no trace.
 * A contributor that fails is logged and skipped — the calendar still shows classes and the other contributors.
 */

type Contribution = CalendarEventsContribution & { module: ModuleKey };

async function runContributor(
  c: Contribution,
  query: CalendarEventsQuery,
): Promise<ContributedCalendarEvent[]> {
  try {
    const mod = await c.load();
    const events = await mod.default(query);
    // Keep only events inside the window (contributors filter too; this guards the layout).
    return events.filter((e) => e.start >= query.from && e.start <= query.to);
  } catch (error) {
    logger.error(
      { contribution: c.id, module: c.module, audience: query.audience, ...errorForLog(error) },
      'calendar events contributor failed',
    );
    return [];
  }
}

function dedupeById(lists: ContributedCalendarEvent[][]): ContributedCalendarEvent[] {
  const seen = new Set<string>();
  const out: ContributedCalendarEvent[] = [];
  for (const e of lists.flat()) {
    if (seen.has(e.id)) continue;
    seen.add(e.id);
    out.push(e);
  }
  return out.sort((a, b) => a.start.getTime() - b.start.getTime());
}

/** Contributed events for the teacher calendar (active workspace). */
export async function teacherCalendarEvents(
  ctx: TeacherContext,
  window: { from: Date; to: Date },
): Promise<ContributedCalendarEvent[]> {
  requireFeature(ctx, 'scheduling');
  const contributions = getContributions(ctx.features, 'calendarEvents');
  if (!contributions.length) return [];
  const query: CalendarEventsQuery = {
    audience: 'teacher',
    userId: ctx.userId,
    orgId: ctx.orgId,
    teacherId: ctx.userId,
    from: window.from,
    to: window.to,
    timeZone: ctx.timeZone,
  };
  return dedupeById(await Promise.all(contributions.map((c) => runContributor(c, query))));
}

/** Contributed events for the student calendar, gated per owning teacher. */
export async function studentCalendarEvents(
  ctx: StudentContext,
  window: { from: Date; to: Date },
): Promise<ContributedCalendarEvent[]> {
  requireFeature(ctx, 'scheduling');
  const contributions = getContributions(ctx.features, 'calendarEvents');
  if (!contributions.length || !ctx.teachers.length) return [];
  const perTeacher = await Promise.all(
    ctx.teachers.map(async (t) => ({ ...t, features: (await studentFeaturesFor(t)).features })),
  );
  const rosters = ctx.rosters.map((r) => ({ studentId: r.studentId, orgId: r.orgId, batchIds: r.batchIds }));
  const lists = await Promise.all(
    contributions.map((c) => {
      const teachers = perTeacher
        .filter((t) => isModuleOn(c.module, t.features))
        .map((t) => ({ teacherId: t.teacherId, orgId: t.orgId }));
      if (!teachers.length) return Promise.resolve([]);
      return runContributor(c, {
        audience: 'student',
        userId: ctx.userId,
        rosters,
        teachers,
        from: window.from,
        to: window.to,
        timeZone: ctx.timeZone,
      });
    }),
  );
  return dedupeById(lists);
}
