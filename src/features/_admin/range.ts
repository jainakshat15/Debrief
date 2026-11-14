import {
  addDays,
  DEFAULT_TIME_ZONE,
  fromZonedDateTime,
  startOfDayInZone,
  toDateKey,
  zonedParts,
} from '@/lib/dates';
import type { RangePreset } from './schemas';

/** A half-open [from, to) date range in the platform's time zone (pure, isomorphic). */
export interface ResolvedRange {
  preset: RangePreset;
  from: Date;
  to: Date;
  /** Inclusive day keys for display and inputs. */
  fromKey: string;
  toKey: string;
  days: number;
  label: string;
  timeZone: string;
}

const PRESET_DAYS: Record<Exclude<RangePreset, 'month' | 'custom'>, number> = {
  '7d': 7,
  '30d': 30,
  '90d': 90,
};

export const RANGE_LABELS: Record<RangePreset, string> = {
  '7d': 'Last 7 days',
  '30d': 'Last 30 days',
  '90d': 'Last 90 days',
  month: 'This month',
  custom: 'Custom range',
};

export function resolveRange(
  input: { range: RangePreset; from?: string; to?: string },
  now: Date = new Date(),
  timeZone: string = DEFAULT_TIME_ZONE,
): ResolvedRange {
  const tomorrow = addDays(startOfDayInZone(now, timeZone), 1);
  let from: Date;
  let to = tomorrow;
  let preset = input.range;
  if (preset === 'custom' && input.from && input.to && input.from <= input.to) {
    from = fromZonedDateTime(input.from, '00:00', timeZone);
    to = addDays(fromZonedDateTime(input.to, '00:00', timeZone), 1);
    // Cap custom ranges at two years to keep aggregations bounded.
    if (to.getTime() - from.getTime() > 731 * 86_400_000) from = addDays(to, -731);
  } else if (preset === 'month') {
    const p = zonedParts(now, timeZone);
    from = fromZonedDateTime(`${p.year}-${String(p.month).padStart(2, '0')}-01`, '00:00', timeZone);
  } else {
    if (preset === 'custom') preset = '30d';
    from = addDays(tomorrow, -PRESET_DAYS[preset]);
  }
  const days = Math.max(1, Math.round((to.getTime() - from.getTime()) / 86_400_000));
  const fromKey = toDateKey(from, timeZone);
  const toKey = toDateKey(addDays(to, -1), timeZone);
  return {
    preset,
    from,
    to,
    fromKey,
    toKey,
    days,
    label: preset === 'custom' ? `${fromKey} to ${toKey}` : RANGE_LABELS[preset],
    timeZone,
  };
}

/** Start of the current calendar month in the zone (AI budgets reset monthly). */
export function startOfMonth(now: Date = new Date(), timeZone: string = DEFAULT_TIME_ZONE): Date {
  const p = zonedParts(now, timeZone);
  return fromZonedDateTime(`${p.year}-${String(p.month).padStart(2, '0')}-01`, '00:00', timeZone);
}

/** Every day key in the range (for zero-filled charts). */
export function dayKeys(range: ResolvedRange): string[] {
  const out: string[] = [];
  for (let d = 0; d < range.days; d++) out.push(toDateKey(addDays(range.from, d + 0.5), range.timeZone));
  return out;
}
