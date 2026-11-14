import { describe, expect, it } from 'vitest';
import { nextCronOccurrence, parseCron } from './cron';

const IST = 'Asia/Kolkata';

describe('parseCron', () => {
  it('parses wildcards, ranges, steps and lists', () => {
    const c = parseCron('*/15 9-17 * * 1-5');
    expect(c.minutes).toEqual([0, 15, 30, 45]);
    expect(c.hours).toEqual([9, 10, 11, 12, 13, 14, 15, 16, 17]);
    expect([...c.daysOfWeek].sort()).toEqual([1, 2, 3, 4, 5]);
    expect(parseCron('0,30 1 1,15 * 7').daysOfWeek.has(0)).toBe(true);
    expect(parseCron('5/20 * * * *').minutes).toEqual([5, 25, 45]);
  });

  it('rejects malformed expressions with a readable message', () => {
    expect(() => parseCron('* * * *')).toThrow(/5 fields/);
    expect(() => parseCron('60 * * * *')).toThrow(/minute/);
    expect(() => parseCron('* 5-2 * * *')).toThrow(/hour/);
    expect(() => parseCron('*/0 * * * *')).toThrow(/minute/);
    expect(() => parseCron('a * * * *')).toThrow(/minute/);
  });
});

describe('nextCronOccurrence', () => {
  it('finds the next daily run in the zone (strictly after)', () => {
    // 01:30 IST = 20:00 UTC the day before.
    expect(nextCronOccurrence('30 1 * * *', new Date('2026-11-14T10:00:00Z'), IST)?.toISOString()).toBe(
      '2026-11-14T20:00:00.000Z',
    );
    expect(nextCronOccurrence('30 1 * * *', new Date('2026-11-14T20:00:00Z'), IST)?.toISOString()).toBe(
      '2026-11-15T20:00:00.000Z',
    );
  });

  it('handles intervals, weekdays and month ends', () => {
    expect(nextCronOccurrence('*/15 * * * *', new Date('2026-11-14T10:07:00Z'), 'UTC')?.toISOString()).toBe(
      '2026-11-14T10:15:00.000Z',
    );
    // 2026-11-14 is a Saturday → next weekday 09:00 is Monday the 16th.
    expect(nextCronOccurrence('0 9 * * 1-5', new Date('2026-11-14T10:00:00Z'), 'UTC')?.toISOString()).toBe(
      '2026-11-16T09:00:00.000Z',
    );
    expect(nextCronOccurrence('0 0 31 * *', new Date('2026-11-14T00:00:00Z'), 'UTC')?.toISOString()).toBe(
      '2026-12-31T00:00:00.000Z',
    );
    // Day-of-month OR day-of-week when both are restricted (classic cron).
    expect(nextCronOccurrence('0 0 20 * 0', new Date('2026-11-14T01:00:00Z'), 'UTC')?.toISOString()).toBe(
      '2026-11-15T00:00:00.000Z',
    );
  });

  it('respects daylight saving time in zones that have it', () => {
    // New York: 2026-11-01 clocks go back; 09:00 local is 14:00 UTC after the change.
    expect(
      nextCronOccurrence('0 9 * * *', new Date('2026-11-01T00:00:00Z'), 'America/New_York')?.toISOString(),
    ).toBe('2026-11-01T14:00:00.000Z');
  });

  it('returns null for expressions that never fire', () => {
    expect(nextCronOccurrence('0 0 31 2 *', new Date('2026-01-01T00:00:00Z'), 'UTC')).toBeNull();
  });
});
