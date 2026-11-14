import type { AssignmentStatus, SubmissionFileKind, SubmissionStatus } from '@/db/schema/assessments';

/**
 * Pure assignment rules (isomorphic, no I/O): deadlines and late policy, the submission state machine, file limits
 * and grade maths. Services call these before writing; components use them to explain what is allowed.
 */

export interface DeadlinePolicy {
  status: AssignmentStatus;
  dueAt: Date | null;
  allowLate: boolean;
  /** Last moment late work is accepted (null with allowLate = any time). */
  lateUntil: Date | null;
  latePenaltyPct: number;
}

export interface SubmissionDeadline {
  /** Per-student extension; replaces the assignment's due date for this student. */
  extendedDueAt: Date | null;
}

export type WindowReason = 'not_shared' | 'closed' | 'deadline_passed' | 'late_window_over';

export type SubmissionWindow =
  | { open: true; late: boolean; penaltyPct: number; closesAt: Date | null }
  | { open: false; reason: WindowReason };

/** The student's own due date: an extension wins over the assignment's due date. */
export function effectiveDueAt(a: Pick<DeadlinePolicy, 'dueAt'>, s?: SubmissionDeadline | null): Date | null {
  return s?.extendedDueAt ?? a.dueAt;
}

/**
 * Can a student hand in work right now, and would it be late?
 * - only shared (`published`) assignments accept work;
 * - before the (possibly extended) due date: on time;
 * - after it: late, if the assignment accepts late work and the late window (`lateUntil`) hasn't ended.
 *   An extension past `lateUntil` moves the end of the window to the extended due date.
 */
export function submissionWindow(
  a: DeadlinePolicy,
  s: SubmissionDeadline | null | undefined,
  now: Date,
): SubmissionWindow {
  if (a.status === 'draft') return { open: false, reason: 'not_shared' };
  if (a.status === 'closed') return { open: false, reason: 'closed' };
  const due = effectiveDueAt(a, s);
  if (!due) return { open: true, late: false, penaltyPct: 0, closesAt: null };
  if (now.getTime() <= due.getTime()) {
    return { open: true, late: false, penaltyPct: 0, closesAt: a.allowLate ? lateEnd(a, due) : due };
  }
  if (!a.allowLate) return { open: false, reason: 'deadline_passed' };
  const end = lateEnd(a, due);
  if (end && now.getTime() > end.getTime()) return { open: false, reason: 'late_window_over' };
  return { open: true, late: true, penaltyPct: clampPct(a.latePenaltyPct), closesAt: end };
}

function lateEnd(a: DeadlinePolicy, due: Date): Date | null {
  if (!a.lateUntil) return null;
  return a.lateUntil.getTime() < due.getTime() ? due : a.lateUntil;
}

function clampPct(n: number): number {
  return Math.min(100, Math.max(0, Math.round(n)));
}

export const WINDOW_MESSAGES: Record<WindowReason, string> = {
  not_shared: "This assignment hasn't been shared yet.",
  closed: 'Your teacher closed this assignment.',
  deadline_passed: 'The deadline has passed and late work isn’t accepted.',
  late_window_over: 'The window for late work has ended.',
};

// ---------------------------------------------------------------- grade maths

/** Final mark after the late penalty, rounded to 2 decimals and kept within 0…marks. */
export function applyLatePenalty(raw: number, penaltyPct: number, marks: number): number {
  const factor = 1 - clampPct(penaltyPct) / 100;
  const value = Math.round(raw * factor * 100) / 100;
  return Math.min(Math.max(0, value), Math.max(0, marks));
}

/** Sum of rubric points (missing criteria count as 0). */
export function rubricTotal(criteria: readonly { id: string }[], scores: Record<string, number>): number {
  return criteria.reduce((sum, c) => sum + (scores[c.id] ?? 0), 0);
}

export function percentOf(score: number | null, max: number): number | null {
  if (score === null || max <= 0) return null;
  return Math.round((score / max) * 100);
}

// ---------------------------------------------------------------- state machine

/**
 * What a student's work looks like to people (derived; the table stores `SubmissionStatus`):
 * assigned (nothing handed in yet, still time) · missing (due date passed, nothing handed in) · submitted ·
 * late (handed in after the due date) · graded · returned (teacher asked for a redo).
 */
export type WorkState = 'assigned' | 'missing' | 'submitted' | 'late' | 'graded' | 'returned';

export interface SubmissionLike extends SubmissionDeadline {
  status: SubmissionStatus;
  late: boolean;
}

export function workState(
  a: Pick<DeadlinePolicy, 'dueAt'>,
  s: SubmissionLike | null | undefined,
  now: Date,
): WorkState {
  if (s?.status === 'graded') return 'graded';
  if (s?.status === 'returned') return 'returned';
  if (s?.status === 'submitted') return s.late ? 'late' : 'submitted';
  const due = effectiveDueAt(a, s);
  return due && now.getTime() > due.getTime() ? 'missing' : 'assigned';
}

export type SubmissionEvent = 'submit' | 'grade' | 'return' | 'request_regrade';

/** Which stored statuses each event may start from (`null` = no submission row yet). */
const ALLOWED_FROM: Record<SubmissionEvent, readonly (SubmissionStatus | null)[]> = {
  /** Resubmitting is allowed until the teacher grades; a returned piece of work can be handed in again. */
  submit: [null, 'opened', 'submitted', 'returned'],
  /** Grading again (after a regrade request or a correction) is allowed. */
  grade: ['submitted', 'graded'],
  return: ['submitted', 'graded'],
  request_regrade: ['graded'],
};

export function canTransition(from: SubmissionStatus | null, event: SubmissionEvent): boolean {
  return ALLOWED_FROM[event].includes(from);
}

export const TRANSITION_MESSAGES: Record<SubmissionEvent, string> = {
  submit: 'This work has already been graded. Ask your teacher to return it if you want to hand it in again.',
  grade: 'There is nothing handed in to grade yet.',
  return: 'Only handed-in work can be returned.',
  request_regrade: 'You can ask for a regrade once your work has been graded.',
};

export function nextStatus(event: SubmissionEvent): SubmissionStatus {
  switch (event) {
    case 'submit':
      return 'submitted';
    case 'grade':
      return 'graded';
    case 'return':
      return 'returned';
    case 'request_regrade':
      return 'graded';
  }
}

// ---------------------------------------------------------------- file limits

const KIND_TESTS: Record<SubmissionFileKind, (mime: string) => boolean> = {
  pdf: (m) => m === 'application/pdf',
  image: (m) => ['image/png', 'image/jpeg', 'image/gif', 'image/webp'].includes(m),
  document: (m) =>
    m === 'application/msword' ||
    m === 'application/rtf' ||
    m === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    m === 'application/vnd.oasis.opendocument.text',
  spreadsheet: (m) =>
    m === 'application/vnd.ms-excel' ||
    m === 'text/csv' ||
    m === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' ||
    m === 'application/vnd.oasis.opendocument.spreadsheet',
  slides: (m) =>
    m === 'application/vnd.ms-powerpoint' ||
    m === 'application/vnd.openxmlformats-officedocument.presentationml.presentation' ||
    m === 'application/vnd.oasis.opendocument.presentation',
  text: (m) => m === 'text/plain' || m === 'text/markdown' || m === 'application/json',
  zip: (m) => m === 'application/zip' || m === 'application/x-zip-compressed',
};

/** File-picker `accept` hints per kind. */
const KIND_ACCEPT: Record<SubmissionFileKind, string> = {
  pdf: '.pdf',
  image: 'image/png,image/jpeg,image/gif,image/webp',
  document: '.doc,.docx,.odt,.rtf',
  spreadsheet: '.xls,.xlsx,.ods,.csv',
  slides: '.ppt,.pptx,.odp',
  text: '.txt,.md,.json',
  zip: '.zip',
};

export const FILE_KIND_LABELS: Record<SubmissionFileKind, string> = {
  pdf: 'PDF',
  image: 'Images',
  document: 'Word documents',
  spreadsheet: 'Spreadsheets',
  slides: 'Slides',
  text: 'Text files',
  zip: 'Zip files',
};

export function normaliseMime(mime: string): string {
  return mime.split(';')[0]?.trim().toLowerCase() ?? '';
}

export function mimeMatchesKinds(mime: string, kinds: readonly SubmissionFileKind[]): boolean {
  const m = normaliseMime(mime);
  const list = kinds.length ? kinds : (Object.keys(KIND_TESTS) as SubmissionFileKind[]);
  return list.some((k) => KIND_TESTS[k](m));
}

export function acceptFor(kinds: readonly SubmissionFileKind[]): string {
  const list = kinds.length ? kinds : (Object.keys(KIND_ACCEPT) as SubmissionFileKind[]);
  return list.map((k) => KIND_ACCEPT[k]).join(',');
}

export interface FileLimits {
  allowFiles: boolean;
  maxFiles: number;
  maxFileMb: number;
  fileKinds: readonly SubmissionFileKind[];
}

export interface CandidateFile {
  filename: string;
  mimeType: string;
  sizeBytes: number;
}

/** Problems with a set of files against an assignment's limits; empty when everything is fine. */
export function fileLimitErrors(files: readonly CandidateFile[], limits: FileLimits): string[] {
  if (files.length === 0) return [];
  if (!limits.allowFiles) return ['This assignment doesn’t take files. Type your answer instead.'];
  const errors: string[] = [];
  if (files.length > limits.maxFiles) {
    errors.push(`You can attach up to ${limits.maxFiles} file${limits.maxFiles === 1 ? '' : 's'}.`);
  }
  const maxBytes = limits.maxFileMb * 1024 * 1024;
  for (const f of files) {
    if (f.sizeBytes > maxBytes) errors.push(`“${f.filename}” is larger than ${limits.maxFileMb} MB.`);
    if (!mimeMatchesKinds(f.mimeType, limits.fileKinds)) {
      errors.push(`“${f.filename}” isn’t an allowed type (${allowedKindsText(limits.fileKinds)}).`);
    }
  }
  return errors;
}

export function allowedKindsText(kinds: readonly SubmissionFileKind[]): string {
  if (!kinds.length) return 'documents or images';
  return kinds.map((k) => FILE_KIND_LABELS[k]).join(', ');
}
