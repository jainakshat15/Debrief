import type { Tone } from '@/components/ui';
import { formatDateTime } from '@/lib/dates';
import type { WorkState } from '../../policy';

/**
 * Display models for the student's work (pure, isomorphic). Pages compute these on the server in the viewer's
 * time zone and pass plain strings to components.
 */

const TWO_DAYS = 2 * 86_400_000;

export interface DueView {
  label: string;
  tone: Tone;
}

/** "Due <datetime>"; red "Overdue · <datetime>" once late; amber when under 2 days are left and it isn't done. */
export function dueView(dueAt: Date | null, done: boolean, now: Date, timeZone: string): DueView | null {
  if (!dueAt) return null;
  const when = formatDateTime(dueAt, { timeZone });
  const left = dueAt.getTime() - now.getTime();
  if (!done && left < 0) return { label: `Overdue · ${when}`, tone: 'danger' };
  if (!done && left < TWO_DAYS) return { label: `Due ${when}`, tone: 'warning' };
  return { label: `Due ${when}`, tone: 'neutral' };
}

export interface MarksView {
  label: string;
  tone: Tone;
}

export function marksView(marks: number, score: number | null): MarksView {
  if (marks <= 0) return { label: 'No marks', tone: 'neutral' };
  if (score !== null) return { label: `${formatScore(score)} / ${marks} marks`, tone: 'success' };
  return { label: `${marks} marks`, tone: 'info' };
}

export function formatScore(score: number): string {
  return Number.isInteger(score) ? String(score) : score.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
}

export interface StatusView {
  label: string;
  tone: Tone;
  hint: string;
}

/** Status pill on the student side: "s/m" once graded · Submitted · Overdue · Redo · To do. */
export function statusView(state: WorkState, score: number | null, marks: number): StatusView {
  switch (state) {
    case 'graded':
      return {
        label: score !== null ? `${formatScore(score)}/${marks}` : 'Graded',
        tone: 'success',
        hint: 'Your teacher has marked this.',
      };
    case 'submitted':
      return { label: 'Submitted', tone: 'warning', hint: 'Handed in. Waiting for your teacher to mark it.' };
    case 'late':
      return {
        label: 'Submitted late',
        tone: 'warning',
        hint: 'Handed in after the deadline. Waiting for your teacher to mark it.',
      };
    case 'missing':
      return { label: 'Overdue', tone: 'danger', hint: 'The deadline has passed and it isn’t done yet.' };
    case 'returned':
      return { label: 'Redo', tone: 'danger', hint: 'Your teacher returned this. Read the feedback and hand it in again.' };
    case 'assigned':
      return { label: 'To do', tone: 'neutral', hint: 'You haven’t handed this in yet.' };
  }
}

/** Done = handed in or marked (counts as "done" for due-chip colouring and the student home). */
export function isDone(state: WorkState): boolean {
  return state === 'submitted' || state === 'late' || state === 'graded';
}
