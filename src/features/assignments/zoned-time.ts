import { addDays, fromZonedDateTime, toDateKey, zonedParts } from '@/lib/dates';

/**
 * Deadline pickers work in the teacher's time zone, not the device's. `DateTimePicker` edits a device-local `Date`,
 * so we hand it a "wall clock" Date whose local fields equal the teacher-zone fields of the instant, and convert the
 * picked wall clock back to the real instant with the teacher's zone. Pure and isomorphic.
 */

const pad = (n: number) => String(n).padStart(2, '0');

/** The instant as a device-local Date showing the same day and time it has in `timeZone`. */
export function toWallClock(instant: Date, timeZone: string): Date {
  const p = zonedParts(instant, timeZone);
  return new Date(p.year, p.month - 1, p.day, p.hour, p.minute, 0, 0);
}

/** The real instant of a device-local wall-clock Date read as a day and time in `timeZone`. */
export function fromWallClock(wall: Date, timeZone: string): Date {
  const date = `${wall.getFullYear()}-${pad(wall.getMonth() + 1)}-${pad(wall.getDate())}`;
  const time = `${pad(wall.getHours())}:${pad(wall.getMinutes())}`;
  return fromZonedDateTime(date, time, timeZone);
}

/** Short zone name, e.g. "IST" for Asia/Kolkata (falls back to the IANA name). */
export function zoneAbbreviation(timeZone: string, at: Date = new Date()): string {
  try {
    const part = new Intl.DateTimeFormat('en-IN', { timeZone, timeZoneName: 'short' })
      .formatToParts(at)
      .find((p) => p.type === 'timeZoneName')?.value;
    return part && part !== timeZone ? part : timeZone;
  } catch {
    return timeZone;
  }
}

/** Help text under deadline pickers: "Times are in Asia/Kolkata (IST)". */
export function timeZoneNote(timeZone: string, at: Date = new Date()): string {
  const abbr = zoneAbbreviation(timeZone, at);
  return abbr === timeZone ? `Times are in ${timeZone}` : `Times are in ${timeZone} (${abbr})`;
}

/** Default deadline for a new assignment: 23:59 in the teacher's zone, `days` days from now. */
export function defaultDueAt(now: Date, timeZone: string, days = 5): Date {
  return fromZonedDateTime(toDateKey(addDays(now, days), timeZone), '23:59', timeZone);
}
