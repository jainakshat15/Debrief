import { fromZonedDateTime, zonedParts } from '@/lib/dates';

/**
 * Weekly recurrence, expanded on wall-clock dates in the class time zone. A class at 18:00 IST every Monday stays
 * at 18:00 local even when the zone has a DST change (e.g. Europe/London in March), so the UTC instant moves.
 * Pure and isomorphic.
 */

export const MAX_OCCURRENCES = 52;

export interface WeeklyRule {
  /** First date "YYYY-MM-DD" (the first occurrence is on or after this date). */
  startDate: string;
  /** "HH:mm" wall clock. */
  time: string;
  /** 0 = Sunday … 6 = Saturday. Empty = the weekday of startDate. */
  weekdays: readonly number[];
  /** Last date (inclusive), "YYYY-MM-DD". */
  until: string;
  timeZone: string;
  max?: number;
}

export interface Occurrence {
  date: string;
  startsAt: Date;
}

/** Weekday (0 = Sunday) of a calendar date key; independent of any zone. */
export function weekdayOf(dateKey: string): number {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1)).getUTCDay();
}

/** Adds whole days to a date key ("2026-11-14" + 3 → "2026-11-17"). */
export function addDaysToKey(dateKey: string, days: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, (d ?? 1) + days));
  return dt.toISOString().slice(0, 10);
}

/** Expands a weekly rule into occurrences (sorted, capped at `max`, default 52). */
export function expandWeekly(rule: WeeklyRule): Occurrence[] {
  const max = Math.min(rule.max ?? MAX_OCCURRENCES, MAX_OCCURRENCES);
  const days = new Set(rule.weekdays.length ? rule.weekdays : [weekdayOf(rule.startDate)]);
  const out: Occurrence[] = [];
  if (rule.until < rule.startDate) return out;
  for (let key = rule.startDate; key <= rule.until && out.length < max; key = addDaysToKey(key, 1)) {
    if (days.has(weekdayOf(key))) out.push({ date: key, startsAt: fromZonedDateTime(key, rule.time, rule.timeZone) });
  }
  return out;
}

/** Wall-clock date and time of an instant in a zone: { date: "2026-11-14", time: "18:00" }. */
export function wallClock(instant: Date, timeZone: string): { date: string; time: string } {
  const p = zonedParts(instant, timeZone);
  const pad = (n: number) => String(n).padStart(2, '0');
  return { date: `${p.year}-${pad(p.month)}-${pad(p.day)}`, time: `${pad(p.hour)}:${pad(p.minute)}` };
}

export const WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
