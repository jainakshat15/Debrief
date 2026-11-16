/** Pure date helpers for the calendar view primitives. All work in the runtime's local time zone. */

export type CalendarTone =
  | "accent"
  | "info"
  | "warning"
  | "danger"
  | "success"
  | "neutral"
  | "data-1"
  | "data-2"
  | "data-3"
  | "data-4"
  | "data-5"
  | "data-6";

/** `solid`: a real event. `planned`: not scheduled yet (planner rows, drafts) — drawn dashed. */
export type CalendarEventVariant = "solid" | "planned";

export interface CalendarEvent {
  id: string;
  title: string;
  start: Date;
  end: Date;
  tone?: CalendarTone;
  /** Default `solid`. */
  variant?: CalendarEventVariant;
  subtitle?: string;
  href?: string;
  /** Short status text shown with the event (e.g. "Live", "Recorded"). */
  status?: string;
  /**
   * A deadline (a moment, not a slot): the month chip reads "Due: <title>" in an outline, the week grid lists it in a
   * "Due" row above the hours, the agenda shows "Due" instead of a duration.
   */
  due?: boolean;
}

export type WeekStart = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export const MINUTES_PER_DAY = 24 * 60;

export function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

export function addDays(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days, date.getHours(), date.getMinutes(), date.getSeconds(), date.getMilliseconds());
}

export function addMonths(date: Date, months: number): Date {
  const target = new Date(date.getFullYear(), date.getMonth() + months, 1);
  const last = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  return new Date(target.getFullYear(), target.getMonth(), Math.min(date.getDate(), last));
}

export function sameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

export function sameMonth(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth();
}

/** Start of the week containing `date` (Monday by default). */
export function startOfWeek(date: Date, weekStartsOn: WeekStart = 1): Date {
  const d = startOfDay(date);
  const diff = (d.getDay() - weekStartsOn + 7) % 7;
  return addDays(d, -diff);
}

export function startOfMonth(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

/** Weeks (rows of 7 days) covering the month of `month`, padded with days of adjacent months. */
export function monthMatrix(month: Date, weekStartsOn: WeekStart = 1): Date[][] {
  const first = startOfMonth(month);
  const gridStart = startOfWeek(first, weekStartsOn);
  const lastDay = new Date(month.getFullYear(), month.getMonth() + 1, 0);
  const weeks: Date[][] = [];
  let cursor = gridStart;
  while (weeks.length === 0 || cursor <= lastDay) {
    const week: Date[] = [];
    for (let i = 0; i < 7; i++) {
      week.push(cursor);
      cursor = addDays(cursor, 1);
    }
    weeks.push(week);
  }
  return weeks;
}

/** The 7 days of the week starting at `weekStart`. */
export function weekDays(weekStart: Date): Date[] {
  const start = startOfDay(weekStart);
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

export function minutesFromMidnight(date: Date): number {
  return date.getHours() * 60 + date.getMinutes();
}

/** Events that touch `day` (multi-day events appear on each day), sorted by start. */
export function eventsOnDay<T extends Pick<CalendarEvent, "start" | "end">>(events: readonly T[], day: Date): T[] {
  const dayStart = startOfDay(day).getTime();
  const dayEnd = addDays(startOfDay(day), 1).getTime();
  return events
    .filter((e) => e.start.getTime() < dayEnd && Math.max(e.end.getTime(), e.start.getTime() + 1) > dayStart)
    .sort((a, b) => a.start.getTime() - b.start.getTime() || b.end.getTime() - a.end.getTime());
}

export interface PositionedEvent<T> {
  event: T;
  /** Minutes from midnight, clamped to the day. */
  startMin: number;
  endMin: number;
  /** Zero-based column within its overlap cluster. */
  column: number;
  /** Number of columns in its overlap cluster. */
  columns: number;
}

/**
 * Lays out one day's events side by side: overlapping events share the width of their cluster.
 * Events shorter than `minDuration` minutes are treated as that long for layout.
 */
export function layoutDayEvents<T extends Pick<CalendarEvent, "start" | "end">>(
  events: readonly T[],
  day: Date,
  minDuration = 20,
): PositionedEvent<T>[] {
  const dayStart = startOfDay(day).getTime();
  const items = eventsOnDay(events, day).map((event) => {
    const startMin = Math.max(0, Math.round((event.start.getTime() - dayStart) / 60000));
    const rawEnd = Math.min(MINUTES_PER_DAY, Math.round((event.end.getTime() - dayStart) / 60000));
    const endMin = Math.max(rawEnd, Math.min(MINUTES_PER_DAY, startMin + minDuration));
    return { event, startMin, endMin, column: 0, columns: 1 };
  });

  const result: PositionedEvent<T>[] = [];
  let cluster: typeof items = [];
  let clusterEnd = -1;
  const flush = () => {
    const colEnds: number[] = [];
    for (const item of cluster) {
      let col = colEnds.findIndex((end) => end <= item.startMin);
      if (col === -1) {
        col = colEnds.length;
        colEnds.push(item.endMin);
      } else {
        colEnds[col] = item.endMin;
      }
      item.column = col;
    }
    for (const item of cluster) {
      item.columns = colEnds.length;
      result.push(item);
    }
    cluster = [];
    clusterEnd = -1;
  };
  for (const item of items) {
    if (cluster.length > 0 && item.startMin >= clusterEnd) flush();
    cluster.push(item);
    clusterEnd = Math.max(clusterEnd, item.endMin);
  }
  if (cluster.length > 0) flush();
  return result;
}

/** ISO date key (yyyy-mm-dd) in local time; handy for React keys. */
export function dateKey(date: Date): string {
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${m}-${d}`;
}

/** Tailwind classes for an event tone: bar/border colour, soft background and the dot. */
export const TONE_CLASSES: Record<CalendarTone, { bar: string; soft: string; dot: string }> = {
  accent: { bar: "border-accent", soft: "bg-accent-soft", dot: "bg-accent" },
  info: { bar: "border-info", soft: "bg-info-soft", dot: "bg-info" },
  warning: { bar: "border-warning", soft: "bg-warning-soft", dot: "bg-warning" },
  danger: { bar: "border-danger", soft: "bg-danger-soft", dot: "bg-danger" },
  success: { bar: "border-success", soft: "bg-success-soft", dot: "bg-success" },
  neutral: { bar: "border-ink-3", soft: "bg-surface-2", dot: "bg-ink-3" },
  "data-1": { bar: "border-data-1", soft: "bg-surface-2", dot: "bg-data-1" },
  "data-2": { bar: "border-data-2", soft: "bg-surface-2", dot: "bg-data-2" },
  "data-3": { bar: "border-data-3", soft: "bg-surface-2", dot: "bg-data-3" },
  "data-4": { bar: "border-data-4", soft: "bg-surface-2", dot: "bg-data-4" },
  "data-5": { bar: "border-data-5", soft: "bg-surface-2", dot: "bg-data-5" },
  "data-6": { bar: "border-data-6", soft: "bg-surface-2", dot: "bg-data-6" },
};

export function formatTime(date: Date, locale?: string): string {
  return new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit" }).format(date);
}
