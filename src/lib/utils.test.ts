import { describe, expect, it } from 'vitest';
import {
  formatDate,
  formatSeconds,
  fromZonedDateTime,
  startOfDayInZone,
  timeZoneOffsetMinutes,
  toDateKey,
} from './dates';
import { idFor, isId, newId, randomToken } from './ids';
import { applyBps, formatINR, paiseToRupees, rupeesToPaise } from './money';
import { zEmail, zId, zPagination, zSlug, toLimitOffset, zDateRange } from './validation';

describe('ids', () => {
  it('creates prefixed, sortable, valid ids', () => {
    const a = newId('cls');
    const b = newId('cls');
    expect(a).toMatch(/^cls_[0-9a-z]{26}$/);
    expect(isId(a, 'cls')).toBe(true);
    expect(isId(a, 'usr')).toBe(false);
    expect(a).not.toBe(b);
    expect(idFor('user').startsWith('usr_')).toBe(true);
    expect(randomToken()).toMatch(/^[A-Za-z0-9_-]{40,}$/);
  });
});

describe('money', () => {
  it('converts and formats INR', () => {
    expect(rupeesToPaise(1499)).toBe(149_900);
    expect(rupeesToPaise(1.005)).toBe(101); // not 100 (binary float)
    expect(rupeesToPaise(0.1 + 0.2)).toBe(30);
    expect(paiseToRupees(149_950)).toBe(1499.5);
    expect(formatINR(149_900)).toBe('₹1,499');
    expect(formatINR(149_950)).toBe('₹1,499.50');
    expect(formatINR(12_345_600)).toBe('₹1,23,456');
    expect(applyBps(10_000, 1800)).toBe(1800);
    expect(() => formatINR(1.5)).toThrow();
  });
});

describe('dates', () => {
  it('converts wall-clock times in a zone', () => {
    const d = fromZonedDateTime('2026-11-14', '18:00', 'Asia/Kolkata');
    expect(d.toISOString()).toBe('2026-11-14T12:30:00.000Z');
    expect(timeZoneOffsetMinutes(d, 'Asia/Kolkata')).toBe(330);
    expect(toDateKey(new Date('2026-11-14T20:00:00Z'), 'Asia/Kolkata')).toBe('2026-11-15');
    expect(startOfDayInZone(new Date('2026-11-14T20:00:00Z'), 'Asia/Kolkata').toISOString()).toBe(
      '2026-11-14T18:30:00.000Z',
    );
    expect(formatDate('2026-11-14T12:30:00Z')).toMatch(/14 Nov 2026/);
  });

  it('handles DST zones', () => {
    expect(fromZonedDateTime('2026-07-01', '09:00', 'Europe/London').toISOString()).toBe(
      '2026-07-01T08:00:00.000Z',
    );
    expect(fromZonedDateTime('2026-12-01', '09:00', 'Europe/London').toISOString()).toBe(
      '2026-12-01T09:00:00.000Z',
    );
  });

  it('formats seconds as a timestamp', () => {
    expect(formatSeconds(1480)).toBe('24:40');
    expect(formatSeconds(3725)).toBe('1:02:05');
  });
});

describe('validation', () => {
  it('validates common pieces', () => {
    expect(zEmail.parse('  Priya@Example.COM ')).toBe('priya@example.com');
    expect(zEmail.safeParse('nope').success).toBe(false);
    expect(zSlug.safeParse('bright-path').success).toBe(true);
    expect(zSlug.safeParse('Bright Path').success).toBe(false);
    expect(zId('cls').safeParse(newId('cls')).success).toBe(true);
    expect(zId('cls').safeParse(newId('usr')).success).toBe(false);
    const p = zPagination.parse({ page: '2', pageSize: '10' });
    expect(toLimitOffset(p)).toEqual({ limit: 10, offset: 10 });
    expect(zDateRange.safeParse({ from: '2026-02-01', to: '2026-01-01' }).success).toBe(false);
  });
});
