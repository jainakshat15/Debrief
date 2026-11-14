import { describe, expect, it } from 'vitest';
import { assessRisk, DEFAULT_THRESHOLDS, type RiskInput } from './risk';

const now = new Date('2026-11-14T00:00:00Z');
const daysAgo = (n: number) => new Date(now.getTime() - n * 86_400_000);
const base: RiskInput = { missed: [], scores: [], attendance: null, lastActiveAt: daysAgo(1), joinedAt: daysAgo(60), now };

describe('falling-behind rules', () => {
  it('an active student with good marks is on track', () => {
    const r = assessRisk({ ...base, scores: [{ pct: 80, at: daysAgo(3) }], attendance: { attended: 4, total: 4 } });
    expect(r).toMatchObject({ score: 0, flagged: false, reasons: [] });
  });

  it('each missed deadline adds 2 points with a readable reason', () => {
    const one = assessRisk({ ...base, missed: [{ title: 'BFS on a grid' }] });
    expect(one.reasons).toEqual([{ rule: 'missed_deadlines', points: 2, text: 'Missed the deadline for “BFS on a grid”' }]);
    expect(one.flagged).toBe(false);
    const two = assessRisk({ ...base, missed: [{ title: 'A' }, { title: 'B' }] });
    expect(two).toMatchObject({ score: 4, flagged: true });
    expect(two.reasons[0]?.text).toBe('2 missed deadlines');
  });

  it('a low average adds 2, a very low average 4', () => {
    expect(assessRisk({ ...base, scores: [{ pct: 55, at: daysAgo(2) }] }).reasons[0]).toMatchObject({ rule: 'low_average', points: 2, text: 'Average score 55% (below 60%)' });
    expect(assessRisk({ ...base, scores: [{ pct: 30, at: daysAgo(2) }] })).toMatchObject({ score: 4, flagged: true });
  });

  it('low attendance needs at least two classes', () => {
    expect(assessRisk({ ...base, attendance: { attended: 0, total: 1 } }).score).toBe(0);
    const r = assessRisk({ ...base, attendance: { attended: 1, total: 4 } });
    expect(r.reasons[0]).toEqual({ rule: 'low_attendance', points: 2, text: 'Attended 1 of 4 classes (25%)' });
    expect(r.attendancePct).toBe(25);
  });

  it('falling scores compare the latest two marks with the earlier ones', () => {
    const scores = [90, 85, 88, 60, 62].map((pct, i) => ({ pct, at: daysAgo(20 - i) }));
    const r = assessRisk({ ...base, scores });
    expect(r.reasons.find((x) => x.rule === 'falling_scores')?.text).toBe('Scores fell from 88% to 61%');
  });

  it('inactivity counts from the last activity or from joining', () => {
    expect(assessRisk({ ...base, lastActiveAt: daysAgo(20) }).reasons[0]?.text).toBe('No activity for 20 days');
    expect(assessRisk({ ...base, lastActiveAt: null, joinedAt: daysAgo(15) }).reasons[0]?.text).toBe('No activity since joining 15 days ago');
    expect(assessRisk({ ...base, lastActiveAt: null, joinedAt: daysAgo(3) }).score).toBe(0);
  });

  it('respects the teacher’s thresholds', () => {
    const t = { ...DEFAULT_THRESHOLDS, averagePct: 50, flagAt: 2 };
    expect(assessRisk({ ...base, scores: [{ pct: 55, at: daysAgo(1) }] }, t).score).toBe(0);
    expect(assessRisk({ ...base, missed: [{ title: 'A' }] }, t).flagged).toBe(true);
  });
});
