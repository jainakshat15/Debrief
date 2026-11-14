import type { FlagReason } from '@/db/schema/insights';

/**
 * Falling-behind rules (pure, isomorphic). Each rule adds risk points and a reason a teacher can read.
 * A student is flagged when the points reach `flagAt`. Defaults follow the prototype: missed deadlines,
 * an average under 60%, attendance under 75% — plus falling scores and inactivity.
 */
export interface RiskThresholds {
  attendancePct: number;
  averagePct: number;
  scoreDropPts: number;
  inactiveDays: number;
  flagAt: number;
}

export const DEFAULT_THRESHOLDS: RiskThresholds = {
  attendancePct: 75,
  averagePct: 60,
  scoreDropPts: 15,
  inactiveDays: 14,
  flagAt: 3,
};

export const THRESHOLD_LIMITS: Record<keyof RiskThresholds, { min: number; max: number }> = {
  attendancePct: { min: 0, max: 100 },
  averagePct: { min: 0, max: 100 },
  scoreDropPts: { min: 1, max: 100 },
  inactiveDays: { min: 1, max: 90 },
  flagAt: { min: 1, max: 20 },
};

export interface RiskInput {
  /** Assigned work past its (extended) due date that the student never handed in. */
  missed: readonly { title: string }[];
  /** Graded marks as percentages with the time they were given. */
  scores: readonly { pct: number; at: Date }[];
  /** Attendance in recorded classes (null when attendance isn't tracked). */
  attendance: { attended: number; total: number } | null;
  /** Latest submission, quiz attempt or class attended (null = never). */
  lastActiveAt: Date | null;
  /** When the student joined (inactivity is counted from here when they were never active). */
  joinedAt: Date;
  now: Date;
}

export interface RiskResult {
  score: number;
  reasons: FlagReason[];
  average: number | null;
  attendancePct: number | null;
  flagged: boolean;
}

const DAY = 86_400_000;

function avg(xs: readonly number[]): number | null {
  return xs.length ? Math.round(xs.reduce((s, x) => s + x, 0) / xs.length) : null;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export function assessRisk(input: RiskInput, t: RiskThresholds = DEFAULT_THRESHOLDS): RiskResult {
  const reasons: FlagReason[] = [];

  if (input.missed.length) {
    const n = input.missed.length;
    const first = input.missed[0]?.title;
    reasons.push({
      rule: 'missed_deadlines',
      points: n * 2,
      text: n === 1 && first ? `Missed the deadline for “${first}”` : `${plural(n, 'missed deadline')}`,
    });
  }

  const sorted = [...input.scores].sort((a, b) => a.at.getTime() - b.at.getTime());
  const average = avg(sorted.map((s) => s.pct));
  if (average !== null && average < t.averagePct) {
    reasons.push({
      rule: 'low_average',
      points: average < t.averagePct - 15 ? 4 : 2,
      text: `Average score ${average}% (below ${t.averagePct}%)`,
    });
  }

  if (sorted.length >= 4) {
    const latest = avg(sorted.slice(-2).map((s) => s.pct));
    const earlier = avg(sorted.slice(-5, -2).map((s) => s.pct));
    if (latest !== null && earlier !== null && earlier - latest >= t.scoreDropPts) {
      reasons.push({ rule: 'falling_scores', points: 2, text: `Scores fell from ${earlier}% to ${latest}%` });
    }
  }

  let attendancePct: number | null = null;
  if (input.attendance && input.attendance.total > 0) {
    attendancePct = Math.round((input.attendance.attended / input.attendance.total) * 100);
    if (input.attendance.total >= 2 && attendancePct < t.attendancePct) {
      reasons.push({
        rule: 'low_attendance',
        points: 2,
        text: `Attended ${input.attendance.attended} of ${input.attendance.total} classes (${attendancePct}%)`,
      });
    }
  }

  const since = input.lastActiveAt ?? input.joinedAt;
  const idleDays = Math.floor((input.now.getTime() - since.getTime()) / DAY);
  if (idleDays >= t.inactiveDays) {
    reasons.push({
      rule: 'inactive',
      points: 2,
      text: input.lastActiveAt ? `No activity for ${idleDays} days` : `No activity since joining ${idleDays} days ago`,
    });
  }

  const score = reasons.reduce((s, r) => s + r.points, 0);
  return { score, reasons, average, attendancePct, flagged: score >= t.flagAt };
}
