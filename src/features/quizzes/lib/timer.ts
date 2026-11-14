/**
 * Quiz timers (pure). The server is the only clock that counts: an attempt stores `startedAt`, `deadlineAt` and, for
 * per-question timers, the question on screen and when it started. The browser only displays the countdown.
 *
 * - `quiz`: one countdown for the whole quiz.
 * - `question`: each question has its own countdown; students can't go back; the overall deadline is the sum.
 * - `both`: per-question countdowns inside a whole-quiz limit (whichever ends first).
 * - Close dates (the share's due date or the teacher closing the quiz) cap the deadline.
 * - A short grace period absorbs network latency; anything later is rejected as late.
 */
export type TimerMode = 'none' | 'quiz' | 'question' | 'both';

export const GRACE_MS = 5_000;

export interface TimerSettings {
  timerMode: TimerMode;
  quizMinutes: number;
  perQuestionSec: number;
}

export function hasQuestionTimer(mode: TimerMode): boolean {
  return mode === 'question' || mode === 'both';
}

export function hasQuizTimer(mode: TimerMode): boolean {
  return mode === 'quiz' || mode === 'both';
}

/** Seconds allowed for each question (in display order). */
export function questionLimits(
  settings: TimerSettings,
  questions: readonly { timeLimitSec: number | null }[],
): number[] {
  return questions.map((q) => Math.max(5, q.timeLimitSec ?? settings.perQuestionSec));
}

/** Total time in seconds a student gets (null = untimed). */
export function totalTimeSec(
  settings: TimerSettings,
  questions: readonly { timeLimitSec: number | null }[],
): number | null {
  const quiz = hasQuizTimer(settings.timerMode) ? settings.quizMinutes * 60 : null;
  const perQ = hasQuestionTimer(settings.timerMode)
    ? questionLimits(settings, questions).reduce((a, b) => a + b, 0)
    : null;
  if (quiz === null) return perQ;
  if (perQ === null) return quiz;
  return Math.min(quiz, perQ);
}

/** The attempt's deadline: start + total time, capped by the close date. Null when neither applies. */
export function attemptDeadline(
  settings: TimerSettings,
  questions: readonly { timeLimitSec: number | null }[],
  startedAt: Date,
  closesAt: Date | null,
): Date | null {
  const total = totalTimeSec(settings, questions);
  const timed = total === null ? null : new Date(startedAt.getTime() + total * 1000);
  if (!closesAt) return timed;
  if (!timed) return closesAt;
  return timed < closesAt ? timed : closesAt;
}

/** True once `now` is past the deadline plus grace (answers and submits are refused). */
export function isPastDeadline(deadlineAt: Date | null, now: Date, graceMs = GRACE_MS): boolean {
  return deadlineAt !== null && now.getTime() > deadlineAt.getTime() + graceMs;
}

/** Whole seconds left (never negative); null when untimed. */
export function secondsLeft(deadlineAt: Date | null, now: Date): number | null {
  if (!deadlineAt) return null;
  return Math.max(0, Math.ceil((deadlineAt.getTime() - now.getTime()) / 1000));
}

export interface QuestionPosition {
  /** Index in display order; equals the question count when every question's time is used up. */
  index: number;
  startedAt: Date;
  endsAt: Date | null;
  finished: boolean;
}

/**
 * Where a per-question attempt really is at `now`: walks forward over questions whose time ran out since the stored
 * position (the student may have closed the tab). Pure, so refresh and the server agree.
 */
export function resolvePosition(
  limitsSec: readonly number[],
  currentIndex: number,
  currentStartedAt: Date,
  now: Date,
): QuestionPosition {
  let index = currentIndex;
  let startedAt = currentStartedAt.getTime();
  while (index < limitsSec.length) {
    const end = startedAt + (limitsSec[index] ?? 0) * 1000;
    if (now.getTime() < end) break;
    startedAt = end;
    index += 1;
  }
  const finished = index >= limitsSec.length;
  const limit = limitsSec[index];
  return {
    index,
    startedAt: new Date(startedAt),
    endsAt: finished || limit === undefined ? null : new Date(startedAt + limit * 1000),
    finished,
  };
}

/** "10 min", "45 s per question", "10 min · 45 s per question", "No time limit". */
export function timeLabel(
  settings: TimerSettings,
  questions: readonly { timeLimitSec: number | null }[],
): string {
  const quiz = `${settings.quizMinutes} min`;
  const perQ = (() => {
    const limits = questionLimits(settings, questions);
    const same = limits.every((l) => l === limits[0]);
    if (same && limits.length) return `${limits[0]} s per question`;
    const total = limits.reduce((a, b) => a + b, 0);
    return `${Math.ceil(total / 60)} min in per-question timers`;
  })();
  switch (settings.timerMode) {
    case 'none':
      return 'No time limit';
    case 'quiz':
      return quiz;
    case 'question':
      return perQ;
    case 'both':
      return `${quiz} · ${perQ}`;
  }
}

/** mm:ss for countdowns. */
export function formatClock(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  const m = Math.floor(s / 60);
  const h = Math.floor(m / 60);
  const mm = String(m % 60).padStart(h ? 2 : 1, '0');
  const ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}
