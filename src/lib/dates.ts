/**
 * Date helpers. Store UTC (`timestamptz`), display in the viewer's time zone (`user.timeZone`, default Asia/Kolkata).
 * Pure and isomorphic.
 */
export const DEFAULT_TIME_ZONE = 'Asia/Kolkata';
export const DEFAULT_LOCALE = 'en-IN';

export type DateInput = Date | string | number;

export function toDate(input: DateInput): Date {
  const d = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(d.getTime())) throw new RangeError(`Invalid date: ${String(input)}`);
  return d;
}

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

const formatterCache = new Map<string, Intl.DateTimeFormat>();
function fmt(locale: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = `${locale}|${JSON.stringify(options)}`;
  let f = formatterCache.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat(locale, options);
    formatterCache.set(key, f);
  }
  return f;
}

export interface FormatOptions {
  timeZone?: string;
  locale?: string;
}

/** "14 Nov 2026" */
export function formatDate(
  input: DateInput,
  { timeZone = DEFAULT_TIME_ZONE, locale = DEFAULT_LOCALE }: FormatOptions = {},
) {
  return fmt(locale, { timeZone, day: 'numeric', month: 'short', year: 'numeric' }).format(toDate(input));
}

/** "6:00 pm" */
export function formatTime(
  input: DateInput,
  { timeZone = DEFAULT_TIME_ZONE, locale = DEFAULT_LOCALE }: FormatOptions = {},
) {
  return fmt(locale, { timeZone, hour: 'numeric', minute: '2-digit' }).format(toDate(input));
}

/** "Thu, 14 Nov 2026, 6:00 pm" */
export function formatDateTime(
  input: DateInput,
  { timeZone = DEFAULT_TIME_ZONE, locale = DEFAULT_LOCALE }: FormatOptions = {},
) {
  return fmt(locale, {
    timeZone,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(toDate(input));
}

/** Calendar parts of an instant in a time zone. */
export function zonedParts(input: DateInput, timeZone = DEFAULT_TIME_ZONE) {
  const parts = fmt('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    weekday: 'short',
  }).formatToParts(toDate(input));
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? '';
  return {
    year: Number(get('year')),
    month: Number(get('month')),
    day: Number(get('day')),
    hour: Number(get('hour')),
    minute: Number(get('minute')),
    second: Number(get('second')),
    weekday: get('weekday'),
  };
}

/** Offset of `timeZone` from UTC at `instant`, in minutes (IST → 330). */
export function timeZoneOffsetMinutes(instant: DateInput, timeZone = DEFAULT_TIME_ZONE): number {
  const d = toDate(instant);
  const p = zonedParts(d, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return Math.round((asUtc - Math.floor(d.getTime() / 1000) * 1000) / 60_000);
}

/** Converts a wall-clock date + time in a zone ("2026-11-14", "18:00", "Asia/Kolkata") to a UTC Date. */
export function fromZonedDateTime(date: string, time: string, timeZone = DEFAULT_TIME_ZONE): Date {
  const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const tm = /^(\d{2}):(\d{2})$/.exec(time);
  if (!dm || !tm) throw new RangeError(`Invalid date/time: ${date} ${time}`);
  const guess = Date.UTC(Number(dm[1]), Number(dm[2]) - 1, Number(dm[3]), Number(tm[1]), Number(tm[2]));
  // Two passes handle DST transitions.
  let ts = guess - timeZoneOffsetMinutes(guess, timeZone) * 60_000;
  ts = guess - timeZoneOffsetMinutes(ts, timeZone) * 60_000;
  return new Date(ts);
}

/** Start of the calendar day containing `input` in `timeZone`, as a UTC Date. */
export function startOfDayInZone(input: DateInput, timeZone = DEFAULT_TIME_ZONE): Date {
  const p = zonedParts(input, timeZone);
  const pad = (n: number) => String(n).padStart(2, '0');
  return fromZonedDateTime(`${p.year}-${pad(p.month)}-${pad(p.day)}`, '00:00', timeZone);
}

/** "YYYY-MM-DD" of `input` in `timeZone`. */
export function toDateKey(input: DateInput, timeZone = DEFAULT_TIME_ZONE): string {
  const p = zonedParts(input, timeZone);
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

export function addMinutes(input: DateInput, minutes: number): Date {
  return new Date(toDate(input).getTime() + minutes * 60_000);
}

export function addDays(input: DateInput, days: number): Date {
  return new Date(toDate(input).getTime() + days * 86_400_000);
}

/** "in 3 hours", "2 days ago" */
export function formatRelative(
  input: DateInput,
  now: DateInput = Date.now(),
  locale = DEFAULT_LOCALE,
): string {
  const diffSec = Math.round((toDate(input).getTime() - toDate(now).getTime()) / 1000);
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
  const abs = Math.abs(diffSec);
  if (abs < 60) return rtf.format(diffSec, 'second');
  if (abs < 3600) return rtf.format(Math.round(diffSec / 60), 'minute');
  if (abs < 86_400) return rtf.format(Math.round(diffSec / 3600), 'hour');
  if (abs < 86_400 * 30) return rtf.format(Math.round(diffSec / 86_400), 'day');
  if (abs < 86_400 * 365) return rtf.format(Math.round(diffSec / (86_400 * 30)), 'month');
  return rtf.format(Math.round(diffSec / (86_400 * 365)), 'year');
}

/** 1480 → "24:40", 3725 → "1:02:05" */
export function formatSeconds(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mm = h ? String(m).padStart(2, '0') : String(m);
  return `${h ? `${h}:` : ''}${mm}:${String(sec).padStart(2, '0')}`;
}
