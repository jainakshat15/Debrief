import 'server-only';
import { and, between, eq, inArray, isNotNull } from 'drizzle-orm';
import { assignmentAudiences, assignments } from '@/db/schema';
import { getDb } from '@/lib/db';
import type { CalendarEventsQuery, ContributedCalendarEvent } from '@/lib/features/types';
import { audienceMatches } from './server/roster';

/**
 * Assignment deadlines on the scheduling calendar (contribution `calendarEvents`, see manifest).
 *
 * Teachers see their own assignments due in the window in the active workspace (drafts dashed as "Draft due"); students
 * see shared or closed assignments for their batches or them, only from teachers the calendar passed in (those with
 * the student side of `assignments` on). The calendar only calls this when `assignments` is effective.
 */
export default async function loadCalendarEvents(
  query: CalendarEventsQuery,
): Promise<ContributedCalendarEvent[]> {
  return query.audience === 'teacher' ? teacherDeadlines(query) : studentDeadlines(query);
}

type TeacherQuery = Extract<CalendarEventsQuery, { audience: 'teacher' }>;
type StudentQuery = Extract<CalendarEventsQuery, { audience: 'student' }>;

async function batchIdsOf(assignmentIds: string[]): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  if (!assignmentIds.length) return out;
  const rows = await getDb()
    .select({ assignmentId: assignmentAudiences.assignmentId, batchId: assignmentAudiences.batchId })
    .from(assignmentAudiences)
    .where(
      and(inArray(assignmentAudiences.assignmentId, assignmentIds), isNotNull(assignmentAudiences.batchId)),
    );
  for (const r of rows) {
    if (!r.batchId) continue;
    const list = out.get(r.assignmentId) ?? [];
    list.push(r.batchId);
    out.set(r.assignmentId, list);
  }
  return out;
}

async function teacherDeadlines(q: TeacherQuery): Promise<ContributedCalendarEvent[]> {
  const rows = await getDb()
    .select({
      id: assignments.id,
      title: assignments.title,
      status: assignments.status,
      dueAt: assignments.dueAt,
      subjectId: assignments.subjectId,
    })
    .from(assignments)
    .where(
      and(
        eq(assignments.orgId, q.orgId),
        eq(assignments.teacherId, q.teacherId),
        isNotNull(assignments.dueAt),
        between(assignments.dueAt, q.from, q.to),
      ),
    );
  const batches = await batchIdsOf(rows.map((r) => r.id));
  return rows.flatMap((r) =>
    r.dueAt
      ? [
          {
            id: `${r.id}:due`,
            title: r.title,
            start: r.dueAt,
            durationMin: 0,
            status: r.status === 'draft' ? 'Draft due' : 'Due',
            subtitle: 'Assignment deadline',
            href: `/teach/assignments/${r.id}`,
            tone: 'warning' as const,
            variant: r.status === 'draft' ? ('planned' as const) : ('solid' as const),
            batchIds: batches.get(r.id) ?? [],
            subjectId: r.subjectId,
          },
        ]
      : [],
  );
}

async function studentDeadlines(q: StudentQuery): Promise<ContributedCalendarEvent[]> {
  const db = getDb();
  const seen = new Set<string>();
  const out: ContributedCalendarEvent[] = [];
  for (const roster of q.rosters) {
    const teacherIds = q.teachers.filter((t) => t.orgId === roster.orgId).map((t) => t.teacherId);
    if (!teacherIds.length) continue;
    const rows = await db
      .selectDistinct({
        id: assignments.id,
        title: assignments.title,
        dueAt: assignments.dueAt,
        subjectId: assignments.subjectId,
      })
      .from(assignments)
      .innerJoin(assignmentAudiences, eq(assignmentAudiences.assignmentId, assignments.id))
      .where(
        and(
          eq(assignments.orgId, roster.orgId),
          inArray(assignments.teacherId, teacherIds),
          inArray(assignments.status, ['published', 'closed']),
          isNotNull(assignments.dueAt),
          between(assignments.dueAt, q.from, q.to),
          audienceMatches(roster.studentId, roster.batchIds),
        ),
      );
    for (const r of rows) {
      if (!r.dueAt || seen.has(r.id)) continue;
      seen.add(r.id);
      out.push({
        id: `${r.id}:due`,
        title: r.title,
        start: r.dueAt,
        durationMin: 0,
        status: 'Due',
        subtitle: 'Assignment deadline',
        href: `/learn/assignments/${r.id}`,
        tone: 'warning',
        // Only the batches this student is in, so the batch filter on their calendar matches.
        batchIds: roster.batchIds,
        subjectId: r.subjectId,
      });
    }
  }
  return out;
}
