/**
 * A small, dependency-free cron evaluator for recurring jobs (`defineSchedule`). Pure and isomorphic.
 *
 * Five fields: `minute hour day-of-month month day-of-week`, evaluated as wall-clock time in a time zone.
 * Each field accepts `*`, numbers, ranges (`1-5`), steps (`*\/15`, `0-30/10`) and lists (`1,15,30`). Day of week is
 * 0-6 (Sunday = 0; 7 is accepted as Sunday). As in classic cron, when both day-of-month and day-of-week are
 * restricted a day matches if either matches.
 */

export interface CronExpression {
  readonly source: string;
  readonly minutes: readonly number[];
  readonly hours: readonly number[];
  readonly daysOfMonth: ReadonlySet<number>;
  readonly months: ReadonlySet<number>;
  readonly daysOfWeek: ReadonlySet<number>;
  readonly domRestricted: boolean;
  readonly dowRestricted: boolean;
}

const FIELDS = [
  { name: 'minute', min: 0, max: 59 },
  { name: 'hour', min: 0, max: 23 },
  { name: 'day of month', min: 1, max: 31 },
  { name: 'month', min: 1, max: 12 },
  { name: 'day of week', min: 0, max: 7 },
] as const;

function parseField(text: string, field: (typeof FIELDS)[number]): number[] {
  const values = new Set<number>();
  for (const part of text.split(',')) {
    const m = /^(\*|(\d+)(?:-(\d+))?)(?:\/(\d+))?$/.exec(part);
    if (!m) throw new RangeError(`Invalid cron ${field.name}: "${part}"`);
    const step = m[4] === undefined ? 1 : Number(m[4]);
    let from: number = field.min;
    let to: number = field.max;
    if (m[1] !== '*') {
      from = Number(m[2]);
      to = m[3] === undefined ? (m[4] === undefined ? from : field.max) : Number(m[3]);
    }
    if (step < 1 || from < field.min || to > field.max || from > to) {
      throw new RangeError(`Invalid cron ${field.name}: "${part}" (allowed ${field.min}-${field.max})`);
    }
    for (let v = from; v <= to; v += step) values.add(v);
  }
  return [...values].sort((a, b) => a - b);
}

/** Parses a 5-field cron expression; throws `RangeError` with a readable message when invalid. */
export function parseCron(source: string): CronExpression {
  const parts = source.trim().split(/\s+/);
  if (parts.length !== 5) throw new RangeError(`Cron needs 5 fields (minute hour day month weekday): "${source}"`);
  const [mi, h, dom, mon, dow] = parts.map((p, i) => parseField(p, FIELDS[i]!)) as [
    number[],
    number[],
    number[],
    number[],
    number[],
  ];
  return {
    source,
    minutes: mi,
    hours: h,
    daysOfMonth: new Set(dom),
    months: new Set(mon),
    daysOfWeek: new Set(dow.map((d) => (d === 7 ? 0 : d))),
    domRestricted: parts[2] !== '*',
    dowRestricted: parts[4] !== '*',
  };
}

function dayMatches(cron: CronExpression, y: number, m: number, d: number): boolean {
  if (!cron.months.has(m)) return false;
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  const domOk = cron.daysOfMonth.has(d);
  const dowOk = cron.daysOfWeek.has(dow);
  if (cron.domRestricted && cron.dowRestricted) return domOk || dowOk;
  return domOk && dowOk;
}

const fmtCache = new Map<string, Intl.DateTimeFormat>();
function zonedYmdHm(instant: Date, timeZone: string) {
  let fmt = fmtCache.get(timeZone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    fmtCache.set(timeZone, fmt);
  }
  const parts = fmt.formatToParts(instant);
  const get = (t: Intl.DateTimeFormatPartTypes) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  return { y: get('year'), m: get('month'), d: get('day'), h: get('hour'), mi: get('minute'), s: get('second') };
}

/** UTC instant of a wall-clock time in `timeZone` (two passes handle DST transitions). */
function zonedToUtc(y: number, m: number, d: number, h: number, mi: number, timeZone: string): Date {
  const guess = Date.UTC(y, m - 1, d, h, mi);
  const offsetAt = (ts: number) => {
    const p = zonedYmdHm(new Date(ts), timeZone);
    return Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi, p.s) - Math.floor(ts / 1000) * 1000;
  };
  let ts = guess - offsetAt(guess);
  ts = guess - offsetAt(ts);
  return new Date(ts);
}

/** Searching further than this means the expression never fires (e.g. "0 0 31 2 *"). */
const MAX_DAYS = 366 * 8;

/** The first fire time strictly after `after`, or null if the expression never fires. */
export function nextCronOccurrence(cron: CronExpression | string, after: Date, timeZone: string): Date | null {
  const expr = typeof cron === 'string' ? parseCron(cron) : cron;
  const start = zonedYmdHm(after, timeZone);
  for (let i = 0; i < MAX_DAYS; i += 1) {
    const day = new Date(Date.UTC(start.y, start.m - 1, start.d + i));
    const y = day.getUTCFullYear();
    const m = day.getUTCMonth() + 1;
    const d = day.getUTCDate();
    if (!dayMatches(expr, y, m, d)) continue;
    for (const h of expr.hours) {
      if (i === 0 && h < start.h) continue;
      for (const mi of expr.minutes) {
        const at = zonedToUtc(y, m, d, h, mi, timeZone);
        if (at.getTime() > after.getTime()) return at;
      }
    }
  }
  return null;
}
