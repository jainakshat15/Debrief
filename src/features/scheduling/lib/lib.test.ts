import { describe, expect, it } from 'vitest';
import { clashesFor, hasBlockingClash } from './clash';
import { addDaysToKey, expandWeekly, wallClock, weekdayOf } from './recurrence';
import { canTransition, classPhase, joinWindow } from './status';

describe('recurrence', () => {
  it('expands weekly on the chosen weekdays in IST', () => {
    // 2026-11-16 is a Monday.
    expect(weekdayOf('2026-11-16')).toBe(1);
    const occ = expandWeekly({ startDate: '2026-11-16', time: '18:00', weekdays: [1, 3], until: '2026-11-30', timeZone: 'Asia/Kolkata' });
    expect(occ.map((o) => o.date)).toEqual(['2026-11-16', '2026-11-18', '2026-11-23', '2026-11-25', '2026-11-30']);
    expect(occ.every((o) => o.startsAt.toISOString().endsWith('12:30:00.000Z'))).toBe(true);
  });

  it('keeps the wall-clock time across a DST change (Europe/London, March 2026)', () => {
    const occ = expandWeekly({ startDate: '2026-03-23', time: '09:00', weekdays: [1], until: '2026-04-06', timeZone: 'Europe/London' });
    expect(occ.map((o) => o.startsAt.toISOString())).toEqual([
      '2026-03-23T09:00:00.000Z', // GMT
      '2026-03-30T08:00:00.000Z', // BST (+1)
      '2026-04-06T08:00:00.000Z',
    ]);
    expect(occ.map((o) => wallClock(o.startsAt, 'Europe/London').time)).toEqual(['09:00', '09:00', '09:00']);
  });

  it('uses the start weekday when none is given, and caps the series', () => {
    expect(expandWeekly({ startDate: '2026-11-14', time: '10:00', weekdays: [], until: '2026-11-28', timeZone: 'UTC' }).map((o) => o.date)).toEqual([
      '2026-11-14',
      '2026-11-21',
      '2026-11-28',
    ]);
    expect(expandWeekly({ startDate: '2026-01-01', time: '10:00', weekdays: [0, 1, 2, 3, 4, 5, 6], until: '2027-12-31', timeZone: 'UTC' })).toHaveLength(52);
    expect(expandWeekly({ startDate: '2026-02-01', time: '10:00', weekdays: [], until: '2026-01-01', timeZone: 'UTC' })).toEqual([]);
    expect(addDaysToKey('2026-12-31', 1)).toBe('2027-01-01');
  });
});

describe('clashes', () => {
  const base = { start: new Date('2026-11-20T12:30:00Z'), durationMin: 60, teacherId: 't1' };
  it('blocks the same batch, warns for the same teacher, ignores back-to-back', () => {
    const others = [
      { ...base, id: 'a', title: 'A', start: new Date('2026-11-20T13:00:00Z'), batchIds: ['b1'] },
      { ...base, id: 'b', title: 'B', start: new Date('2026-11-20T13:00:00Z'), batchIds: ['b2'] },
      { ...base, id: 'c', title: 'C', start: new Date('2026-11-20T13:30:00Z'), batchIds: ['b1'] },
      { ...base, id: 'd', title: 'D', teacherId: 't2', batchIds: ['b3'], studentIds: ['s1'] },
    ];
    const clashes = clashesFor({ ...base, id: 'x', title: 'X', batchIds: ['b1'], studentIds: ['s1'] }, others, new Map([['b1', 'DSA Batch 7']]));
    expect(clashes.map((c) => [c.withId, c.kind, c.severity])).toEqual([
      ['a', 'batch', 'block'],
      ['b', 'teacher', 'warn'],
      ['d', 'student', 'block'],
    ]);
    expect(clashes[0]?.message).toContain('DSA Batch 7');
    expect(hasBlockingClash(clashes)).toBe(true);
  });
});

describe('status', () => {
  it('allows only lifecycle transitions', () => {
    expect(canTransition('scheduled', 'bot_joining')).toBe(true);
    expect(canTransition('scheduled', 'ready')).toBe(false);
    expect(canTransition('processing', 'needs_review')).toBe(true);
    expect(canTransition('cancelled', 'recording')).toBe(false);
  });

  it('derives phases and the join window', () => {
    const now = new Date('2026-11-20T12:25:00Z');
    const start = new Date('2026-11-20T12:30:00Z');
    expect(classPhase('scheduled', start, 60, now)).toBe('upcoming');
    expect(classPhase('scheduled', new Date('2026-11-19T12:30:00Z'), 60, now)).toBe('past');
    expect(classPhase('needs_review', start, 60, now)).toBe('to_review');
    expect(joinWindow(start, 60, now).open).toBe(true);
    expect(joinWindow(start, 60, new Date('2026-11-20T12:15:00Z')).open).toBe(false);
    expect(joinWindow(start, 60, new Date('2026-11-20T13:31:00Z')).ended).toBe(true);
  });
});
