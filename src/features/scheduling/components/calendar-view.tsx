'use client';

import { useEffect, useMemo, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { CalendarDays, ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import {
  addMonths,
  Button,
  CalendarAgenda,
  CalendarMonth,
  CalendarWeek,
  Card,
  EmptyState,
  IconButton,
  InfoTip,
  Link,
  SegmentedControl,
  Select,
  startOfWeek,
  TONE_CLASSES,
  useIsPhone,
  useViewerLocale,
  type CalendarEvent,
  type CalendarTone,
} from '@/components/ui';
import { dateFromKey, keyFromDate } from './date-keys';
import { ScheduleClassDialog, type ScheduleFormData, type SchedulePrefill } from './schedule-class-dialog';

export interface CalendarItem {
  id: string;
  /** `class`: scheduled class; `planned`: planner draft row; `event`: contributed by another feature (deadlines…). */
  kind: 'class' | 'planned' | 'event';
  title: string;
  /** Wall-clock "YYYY-MM-DDTHH:mm" in the viewer's zone. */
  start: string;
  durationMin: number;
  tone: CalendarTone;
  /** `planned` draws a dashed chip. Planner rows are always planned. */
  variant?: 'solid' | 'planned';
  subtitle?: string;
  href?: string;
  status?: string;
  /** A deadline (a moment in time): "Due: …" chip, the week's "Due" row. */
  due?: boolean;
  batchIds: string[];
  subjectId: string | null;
}

type View = 'month' | 'week' | 'agenda';

function toLocal(wall: string) {
  const [d, t] = wall.split('T');
  const base = dateFromKey(d ?? '1970-01-01');
  const [h, m] = (t ?? '00:00').split(':').map(Number);
  base.setHours(h ?? 0, m ?? 0, 0, 0);
  return base;
}

const ALL = 'all';
const AGENDA_DAYS = 42;

function addDaysTo(d: Date, days: number) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days);
}

/**
 * Calendar (month / week / agenda, agenda by default on phones). Classes are filled, planned rows from the planner
 * are dashed and marked "Planned", events other features contribute (assignment deadlines…) show with their own
 * status. Teachers click an empty day or hour (today onwards) to schedule a class there. Dates and times use the
 * viewer's locale and zone (ViewerLocaleProvider in the shells).
 */
export function CalendarView({
  items,
  anchor,
  windowFrom,
  windowTo,
  today,
  timeZone,
  batches,
  subjects,
  scheduleData,
}: {
  items: CalendarItem[];
  anchor: string;
  windowFrom: string;
  windowTo: string;
  today: string;
  timeZone: string;
  batches: { id: string; name: string; tone: CalendarTone }[];
  subjects: { id: string; name: string }[];
  /** Teacher only: enables "Schedule a class" from empty days and hours. */
  scheduleData?: ScheduleFormData;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const isPhone = useIsPhone();
  const { locale } = useViewerLocale();
  // null = not chosen yet: Agenda on phones, Month elsewhere.
  const [chosenView, setView] = useState<View | null>(null);
  const view: View = chosenView ?? (isPhone ? 'agenda' : 'month');
  const [cursor, setCursor] = useState(() => dateFromKey(anchor));
  const [seenAnchor, setSeenAnchor] = useState(anchor);
  if (seenAnchor !== anchor) {
    setSeenAnchor(anchor);
    setCursor(dateFromKey(anchor));
  }
  const [batch, setBatch] = useState(ALL);
  const [subject, setSubject] = useState(ALL);
  const [prefill, setPrefill] = useState<SchedulePrefill | null>(null);

  // Ask the server for another window when the cursor leaves the loaded one.
  useEffect(() => {
    const key = keyFromDate(cursor);
    if (key < windowFrom || key > windowTo) router.replace(`${pathname}?d=${key}`, { scroll: false });
  }, [cursor, windowFrom, windowTo, pathname, router]);

  const events: (CalendarEvent & { kind: CalendarItem['kind'] })[] = useMemo(
    () =>
      items
        .filter(
          (i) =>
            (batch === ALL || i.batchIds.includes(batch)) && (subject === ALL || i.subjectId === subject),
        )
        .map((i) => {
          const start = toLocal(i.start);
          const planned = i.kind === 'planned' || i.variant === 'planned';
          return {
            id: i.id,
            kind: i.kind,
            title: i.title,
            start,
            end: new Date(start.getTime() + i.durationMin * 60_000),
            tone: i.kind === 'planned' ? 'neutral' : i.tone,
            variant: planned ? 'planned' : 'solid',
            subtitle: i.subtitle,
            href: i.href,
            status: i.kind === 'planned' ? 'Planned' : i.status,
            due: i.due,
          };
        }),
    [items, batch, subject],
  );
  const todayDate = dateFromKey(today);
  const canSchedule = (d: Date) => Boolean(scheduleData) && keyFromDate(d) >= today;
  const weekStart = startOfWeek(cursor, 1);
  const agendaFrom = cursor < todayDate ? cursor : todayDate;
  // The range on screen: the heading and the counts describe it.
  const [rangeFrom, rangeTo] =
    view === 'week'
      ? [weekStart, addDaysTo(weekStart, 7)]
      : view === 'agenda'
        ? [agendaFrom, addDaysTo(agendaFrom, AGENDA_DAYS)]
        : [new Date(cursor.getFullYear(), cursor.getMonth(), 1), new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1)];
  const label =
    view === 'month'
      ? cursor.toLocaleDateString(locale, { month: 'long', year: 'numeric' })
      : new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric' }).formatRange(
          rangeFrom,
          addDaysTo(rangeTo, -1),
        );
  const step = (dir: 1 | -1) =>
    setCursor((c) =>
      view === 'week' ? new Date(c.getFullYear(), c.getMonth(), c.getDate() + 7 * dir) : addMonths(c, dir),
    );
  const inRange = events.filter((e) => e.start >= rangeFrom && e.start < rangeTo);
  const classes = inRange.filter((e) => e.kind === 'class').length;
  const planned = inRange.filter((e) => e.kind === 'planned').length;
  const deadlines = inRange.filter((e) => e.kind === 'event' && e.due).length;
  const others = inRange.length - classes - planned - deadlines;
  const hasPlanned = events.some((e) => e.kind === 'planned');
  const hasDeadlines = events.some((e) => e.due);
  // The week grid starts at 7:00 unless something that week starts earlier.
  const weekEnd = addDaysTo(weekStart, 7);
  const weekStartHour = Math.min(
    7,
    ...events.filter((e) => !e.due && e.start >= weekStart && e.start < weekEnd).map((e) => e.start.getHours()),
  );

  return (
    <Card padding="md" className="grid gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" onClick={() => setCursor(dateFromKey(today))}>
          Today
        </Button>
        <IconButton
          label={view === 'week' ? 'Previous week' : 'Previous month'}
          icon={<ChevronLeft />}
          onClick={() => step(-1)}
        />
        <IconButton
          label={view === 'week' ? 'Next week' : 'Next month'}
          icon={<ChevronRight />}
          onClick={() => step(1)}
        />
        <h2 className="mr-auto font-display text-h3 text-ink" aria-live="polite">
          {label}
        </h2>
        <SegmentedControl<View>
          aria-label="View"
          value={view}
          onValueChange={setView}
          options={[
            { value: 'month', label: 'Month' },
            { value: 'week', label: 'Week' },
            { value: 'agenda', label: 'Agenda' },
          ]}
        />
        <div className="flex gap-2 max-sm:w-full max-sm:[&>*]:flex-1">
          <Select
            aria-label="Batch"
            value={batch}
            onValueChange={setBatch}
            options={[
              { value: ALL, label: 'All batches' },
              ...batches.map((b) => ({ value: b.id, label: b.name })),
            ]}
          />
          {subjects.length > 0 && (
            <Select
              aria-label="Subject"
              value={subject}
              onValueChange={setSubject}
              options={[
                { value: ALL, label: 'All subjects' },
                ...subjects.map((s) => ({ value: s.id, label: s.name })),
              ]}
            />
          )}
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-small text-ink-2">
        <div className="flex flex-wrap items-center gap-3">
          {batches.map((b) => (
            <span key={b.id} className="inline-flex items-center gap-1.5">
              <span aria-hidden className={`size-2.5 rounded-full ${TONE_CLASSES[b.tone].dot}`} />
              {b.name}
            </span>
          ))}
          {(hasDeadlines || hasPlanned) && (
            <>
              {batches.length > 0 && <span aria-hidden className="h-4 w-px bg-line" />}
              <span className="inline-flex items-center gap-1.5">
                <span aria-hidden className="inline-block h-2.5 w-4 rounded-[3px] bg-ink-3/60" />
                Class
              </span>
              {hasDeadlines && (
                <span className="inline-flex items-center gap-1.5">
                  <span aria-hidden className="inline-block h-2.5 w-4 rounded-[3px] border border-ink-3" />
                  Deadline
                </span>
              )}
              {hasPlanned && (
                <span className="inline-flex items-center gap-1.5">
                  <span
                    aria-hidden
                    className="inline-block h-2.5 w-4 rounded-[3px] border border-dashed border-ink-3"
                  />
                  Planned
                </span>
              )}
            </>
          )}
          <InfoTip label="About the calendar">
            Colour shows the batch. Times are in {timeZone}.
            {hasDeadlines ? ' Deadlines are the due dates of work you shared.' : ''}
            {hasPlanned
              ? ' Dashed rows are planned in the planner and not scheduled yet: students don’t see them.'
              : ''}
            {scheduleData ? ' Click an empty day or hour from today onwards to schedule a class.' : ''}
          </InfoTip>
        </div>
        <span className="text-ink-3">
          {classes} class{classes === 1 ? '' : 'es'}
          {deadlines ? ` · ${deadlines} deadline${deadlines === 1 ? '' : 's'}` : ''}
          {planned ? ` · ${planned} planned` : ''}
          {others ? ` · ${others} other event${others === 1 ? '' : 's'}` : ''}
        </span>
      </div>
      {view === 'month' && (
        <CalendarMonth
          month={cursor}
          events={events}
          today={todayDate}
          selectedDate={cursor}
          onSelectedDateChange={setCursor}
          onEventClick={(e) => e.href && router.push(e.href)}
          onDayClick={(d) => {
            setCursor(d);
            if (canSchedule(d) && !isPhone)
              setPrefill({ date: keyFromDate(d), batchId: batch === ALL ? undefined : batch });
          }}
        />
      )}
      {view === 'week' && (
        <CalendarWeek
          weekStart={weekStart}
          events={events}
          startHour={weekStartHour}
          onEventClick={(e) => e.href && router.push(e.href)}
          onSlotClick={
            scheduleData
              ? (start) => {
                  if (!canSchedule(start)) return;
                  setPrefill({
                    date: keyFromDate(start),
                    time: `${String(start.getHours()).padStart(2, '0')}:00`,
                    batchId: batch === ALL ? undefined : batch,
                  });
                }
              : undefined
          }
        />
      )}
      {view === 'agenda' && (
        <CalendarAgenda
          events={events}
          from={agendaFrom}
          days={AGENDA_DAYS}
          today={todayDate}
          onEventClick={(e) => e.href && router.push(e.href)}
          renderActions={(e) =>
            e.href ? (
              <Button asChild size="sm">
                <Link href={e.href} variant="plain" aria-label={`Open ${e.title}`}>
                  Open
                </Link>
              </Button>
            ) : null
          }
          emptyState={
            <EmptyState
              size="compact"
              icon={<CalendarDays aria-hidden />}
              title="Nothing in the next six weeks"
              action={
                scheduleData ? (
                  <Button variant="primary" iconLeft={<Plus aria-hidden />} onClick={() => setPrefill({})}>
                    Schedule a class
                  </Button>
                ) : undefined
              }
            />
          }
        />
      )}
      {scheduleData && (
        <ScheduleClassDialog
          data={scheduleData}
          open={prefill !== null}
          onOpenChange={(o) => !o && setPrefill(null)}
          prefill={prefill ?? undefined}
        />
      )}
    </Card>
  );
}
