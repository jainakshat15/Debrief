import { describe, expect, it } from 'vitest';
import { defaultDueAt, fromWallClock, timeZoneNote, toWallClock } from './zoned-time';

describe('deadline pickers in the teacher time zone', () => {
  it('shows an instant as its wall clock in the teacher zone, whatever the device zone', () => {
    // 18:29 UTC = 23:59 IST
    const instant = new Date('2026-11-14T18:29:00.000Z');
    const wall = toWallClock(instant, 'Asia/Kolkata');
    expect([wall.getFullYear(), wall.getMonth() + 1, wall.getDate(), wall.getHours(), wall.getMinutes()]).toEqual([
      2026, 11, 14, 23, 59,
    ]);
    const ny = toWallClock(instant, 'America/New_York');
    expect([ny.getDate(), ny.getHours(), ny.getMinutes()]).toEqual([14, 13, 29]);
  });

  it('reads a picked wall clock as a time in the teacher zone', () => {
    const picked = new Date(2026, 10, 20, 9, 30); // device-local fields: 20 Nov 09:30
    expect(fromWallClock(picked, 'Asia/Kolkata').toISOString()).toBe('2026-11-20T04:00:00.000Z');
    expect(fromWallClock(picked, 'Europe/London').toISOString()).toBe('2026-11-20T09:30:00.000Z');
    expect(fromWallClock(new Date(2026, 6, 1, 9, 0), 'Europe/London').toISOString()).toBe('2026-07-01T08:00:00.000Z');
  });

  it('round-trips instants', () => {
    for (const tz of ['Asia/Kolkata', 'America/Los_Angeles', 'Asia/Kathmandu', 'UTC']) {
      const instant = new Date('2026-03-02T10:45:00.000Z');
      expect(fromWallClock(toWallClock(instant, tz), tz).toISOString()).toBe(instant.toISOString());
    }
  });

  it('defaults a new deadline to 23:59 in the teacher zone', () => {
    const now = new Date('2026-11-14T20:00:00.000Z'); // already 15 Nov 01:30 in IST
    expect(defaultDueAt(now, 'Asia/Kolkata').toISOString()).toBe('2026-11-20T18:29:00.000Z');
    expect(defaultDueAt(now, 'UTC').toISOString()).toBe('2026-11-19T23:59:00.000Z');
  });

  it('names the zone in the field help', () => {
    expect(timeZoneNote('Asia/Kolkata')).toMatch(/^Times are in Asia\/Kolkata/);
    expect(timeZoneNote('UTC')).toMatch(/UTC/);
  });
});
