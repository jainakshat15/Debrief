import 'server-only';
import { Page, PageHeader } from '@/components/ui';
import { plannedRowsBetween } from '@/features/planner';
import { addDays, fromZonedDateTime, toDateKey } from '@/lib/dates';
import { isEnabled } from '@/lib/features';
import { addDaysToKey, wallClock } from '../lib/recurrence';
import type { ContributedCalendarEvent } from '@/lib/features/types';
import { studentCalendarEvents, teacherCalendarEvents } from '../server/calendar-events';
import { listClasses, listStudentClasses, type ClassSummary } from '../server/queries';
import { loadScheduleFormData, studentPageContext, teacherPageContext } from '../server/page-data';
import { BATCH_CAL_TONE, syllabusCrumb } from './class-bits';
import { CalendarView, type CalendarItem } from './calendar-view';
import { FeatureOffPage } from './feature-off';
import { ScheduleButton } from './schedule-class-dialog';

const WINDOW_DAYS = 50;

function windowAround(d: string | undefined, timeZone: string) {
  const today = toDateKey(new Date(), timeZone);
  const anchor = d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : today;
  const from = addDaysToKey(anchor, -WINDOW_DAYS);
  const to = addDaysToKey(anchor, WINDOW_DAYS);
  return {
    today,
    anchor,
    from,
    to,
    fromDate: fromZonedDateTime(from, '00:00', timeZone),
    toDate: fromZonedDateTime(to, '23:59', timeZone),
  };
}

function classItem(c: ClassSummary, timeZone: string, href: string): CalendarItem {
  const w = wallClock(c.startsAt, timeZone);
  return {
    id: c.id,
    kind: 'class',
    title: c.title,
    start: `${w.date}T${w.time}`,
    durationMin: c.durationMin,
    tone: c.status === 'cancelled' ? 'danger' : (BATCH_CAL_TONE[c.batches[0]?.color ?? 'accent'] ?? 'data-1'),
    subtitle: [c.batches.map((b) => b.name).join(', '), syllabusCrumb(c)].filter(Boolean).join(' · '),
    href,
    status:
      c.status === 'cancelled'
        ? 'Cancelled'
        : c.phase === 'upcoming'
          ? undefined
          : c.status === 'needs_review'
            ? 'Needs review'
            : undefined,
    batchIds: c.batches.map((b) => b.id),
    subjectId: c.subject?.id ?? null,
  };
}

/** An event another feature contributed (e.g. an assignment deadline), in the viewer's wall clock. */
function contributedItem(e: ContributedCalendarEvent, timeZone: string): CalendarItem {
  const w = wallClock(e.start, timeZone);
  return {
    id: e.id,
    kind: 'event',
    title: e.title,
    start: `${w.date}T${w.time}`,
    durationMin: e.durationMin,
    tone: e.tone ?? 'warning',
    variant: e.variant ?? 'solid',
    subtitle: e.subtitle,
    href: e.href,
    status: e.status,
    due: e.durationMin === 0,
    batchIds: e.batchIds,
    subjectId: e.subjectId,
  };
}

function legend(classes: ClassSummary[]) {
  const m = new Map<string, { id: string; name: string; tone: CalendarItem['tone'] }>();
  for (const c of classes)
    for (const b of c.batches)
      m.set(b.id, { id: b.id, name: b.name, tone: BATCH_CAL_TONE[b.color] ?? 'data-1' });
  return [...m.values()].sort((a, b) => a.name.localeCompare(b.name));
}

function subjectsOf(classes: ClassSummary[]) {
  const m = new Map<string, string>();
  for (const c of classes) if (c.subject) m.set(c.subject.id, c.subject.name);
  return [...m].map(([id, name]) => ({ id, name }));
}

/** "Classes, deadlines and planned lessons": only what this teacher's features put on the calendar. */
function calendarScope(deadlines: boolean, planned: boolean) {
  const parts = ['Classes', ...(deadlines ? ['deadlines'] : []), ...(planned ? ['planned lessons'] : [])];
  return parts.length === 1 ? 'Your classes' : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`;
}

/** /teach/calendar */
export async function TeacherCalendarPage({ d }: { d: string | undefined }) {
  const ctx = await teacherPageContext('/teach/calendar');
  if (!isEnabled(ctx, 'scheduling')) return <FeatureOffPage feature="scheduling" audience="teacher" />;
  const w = windowAround(d, ctx.timeZone);
  const [classes, planned, scheduleData, contributed] = await Promise.all([
    listClasses(ctx, { from: w.fromDate, to: w.toDate }),
    plannedRowsBetween(ctx, w.fromDate, w.toDate),
    loadScheduleFormData(ctx),
    teacherCalendarEvents(ctx, { from: w.fromDate, to: w.toDate }),
  ]);
  const items: CalendarItem[] = [
    ...classes.map((c) => classItem(c, ctx.timeZone, `/teach/classes/${c.id}`)),
    ...planned.map((p) => {
      const wc = wallClock(p.startsAt, ctx.timeZone);
      return {
        id: p.id,
        kind: 'planned' as const,
        title: p.title,
        start: `${wc.date}T${wc.time}`,
        durationMin: p.durationMin,
        tone: 'neutral' as const,
        variant: 'planned' as const,
        subtitle: p.planName,
        href: `/teach/planner?plan=${p.planId}`,
        batchIds: p.batchIds,
        subjectId: null,
      };
    }),
    ...contributed.map((e) => contributedItem(e, ctx.timeZone)),
  ];
  return (
    <Page width="wide">
      <PageHeader
        title="Calendar"
        description={`${calendarScope(contributed.length > 0, isEnabled(ctx, 'planner'))} in one view. Click an empty day or hour to schedule a class.`}
        actions={<ScheduleButton data={scheduleData} />}
      />
      <CalendarView
        items={items}
        anchor={w.anchor}
        windowFrom={w.from}
        windowTo={w.to}
        today={w.today}
        timeZone={ctx.timeZone}
        batches={legend(classes)}
        subjects={subjectsOf(classes)}
        scheduleData={scheduleData}
      />
    </Page>
  );
}

/** /learn/calendar */
export async function StudentCalendarPage({ d }: { d: string | undefined }) {
  const ctx = await studentPageContext('/learn/calendar');
  if (!ctx.features.has('scheduling')) return <FeatureOffPage feature="scheduling" audience="student" />;
  const w = windowAround(d, ctx.timeZone);
  const [classes, contributed] = await Promise.all([
    listStudentClasses(ctx, { from: addDays(w.fromDate, 0), to: w.toDate }),
    studentCalendarEvents(ctx, { from: w.fromDate, to: w.toDate }),
  ]);
  return (
    <Page width="wide">
      <PageHeader title="Calendar" description="Your classes across all your batches." />
      <CalendarView
        items={[
          ...classes.map((c) => classItem(c, ctx.timeZone, `/learn/classes/${c.id}`)),
          ...contributed.map((e) => contributedItem(e, ctx.timeZone)),
        ]}
        anchor={w.anchor}
        windowFrom={w.from}
        windowTo={w.to}
        today={w.today}
        timeZone={ctx.timeZone}
        batches={legend(classes)}
        subjects={subjectsOf(classes)}
      />
    </Page>
  );
}
