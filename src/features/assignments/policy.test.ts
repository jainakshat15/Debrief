import { describe, expect, it } from 'vitest';
import {
  acceptFor,
  applyLatePenalty,
  canTransition,
  effectiveDueAt,
  fileLimitErrors,
  submissionWindow,
  workState,
  type DeadlinePolicy,
} from './policy';

const due = new Date('2026-11-20T18:30:00Z');
const at = (iso: string) => new Date(iso);
const base: DeadlinePolicy = { status: 'published', dueAt: due, allowLate: false, lateUntil: null, latePenaltyPct: 0 };

describe('late policy', () => {
  it('accepts on-time work without a penalty', () => {
    expect(submissionWindow(base, null, at('2026-11-20T18:00:00Z'))).toMatchObject({ open: true, late: false, penaltyPct: 0 });
    expect(submissionWindow(base, null, due)).toMatchObject({ open: true, late: false });
  });

  it('refuses work after the deadline when late work is off', () => {
    expect(submissionWindow(base, null, at('2026-11-20T18:31:00Z'))).toEqual({ open: false, reason: 'deadline_passed' });
  });

  it('accepts late work until lateUntil with the penalty', () => {
    const p = { ...base, allowLate: true, lateUntil: at('2026-11-22T18:30:00Z'), latePenaltyPct: 20 };
    expect(submissionWindow(p, null, at('2026-11-21T00:00:00Z'))).toMatchObject({ open: true, late: true, penaltyPct: 20 });
    expect(submissionWindow(p, null, at('2026-11-22T18:31:00Z'))).toEqual({ open: false, reason: 'late_window_over' });
  });

  it('accepts late work any time when lateUntil is empty', () => {
    const p = { ...base, allowLate: true, latePenaltyPct: 10 };
    expect(submissionWindow(p, null, at('2027-03-01T00:00:00Z'))).toMatchObject({ open: true, late: true, penaltyPct: 10 });
  });

  it('blocks drafts and closed assignments', () => {
    expect(submissionWindow({ ...base, status: 'draft' }, null, at('2026-11-01T00:00:00Z'))).toEqual({ open: false, reason: 'not_shared' });
    expect(submissionWindow({ ...base, status: 'closed' }, null, at('2026-11-01T00:00:00Z'))).toEqual({ open: false, reason: 'closed' });
  });

  it('applies the penalty and clamps to the marks', () => {
    expect(applyLatePenalty(18, 10, 20)).toBe(16.2);
    expect(applyLatePenalty(7, 0, 10)).toBe(7);
    expect(applyLatePenalty(15, 0, 10)).toBe(10);
    expect(applyLatePenalty(5, 150, 10)).toBe(0);
    expect(applyLatePenalty(10, 33, 10)).toBe(6.7);
  });
});

describe('deadline extensions', () => {
  it('an extension replaces the due date for that student only', () => {
    const ext = { extendedDueAt: at('2026-11-23T18:30:00Z') };
    expect(effectiveDueAt(base, ext)).toEqual(ext.extendedDueAt);
    expect(submissionWindow(base, ext, at('2026-11-22T00:00:00Z'))).toMatchObject({ open: true, late: false });
    expect(submissionWindow(base, null, at('2026-11-22T00:00:00Z'))).toMatchObject({ open: false });
  });

  it('an extension past lateUntil moves the end of the late window', () => {
    const p = { ...base, allowLate: true, lateUntil: at('2026-11-21T18:30:00Z'), latePenaltyPct: 10 };
    const ext = { extendedDueAt: at('2026-11-25T18:30:00Z') };
    expect(submissionWindow(p, ext, at('2026-11-24T00:00:00Z'))).toMatchObject({ open: true, late: false });
    expect(submissionWindow(p, ext, at('2026-11-25T19:00:00Z'))).toEqual({ open: false, reason: 'late_window_over' });
  });
});

describe('submission state machine', () => {
  const now = at('2026-11-21T00:00:00Z');
  it('derives what people see', () => {
    expect(workState(base, null, at('2026-11-19T00:00:00Z'))).toBe('assigned');
    expect(workState(base, null, now)).toBe('missing');
    expect(workState(base, { status: 'opened', late: false, extendedDueAt: null }, now)).toBe('missing');
    expect(workState(base, { status: 'opened', late: false, extendedDueAt: at('2026-11-25T00:00:00Z') }, now)).toBe('assigned');
    expect(workState(base, { status: 'submitted', late: false, extendedDueAt: null }, now)).toBe('submitted');
    expect(workState(base, { status: 'submitted', late: true, extendedDueAt: null }, now)).toBe('late');
    expect(workState(base, { status: 'graded', late: true, extendedDueAt: null }, now)).toBe('graded');
    expect(workState(base, { status: 'returned', late: false, extendedDueAt: null }, now)).toBe('returned');
  });

  it('allows only valid transitions', () => {
    expect(canTransition(null, 'submit')).toBe(true);
    expect(canTransition('submitted', 'submit')).toBe(true);
    expect(canTransition('returned', 'submit')).toBe(true);
    expect(canTransition('graded', 'submit')).toBe(false);
    expect(canTransition('opened', 'grade')).toBe(false);
    expect(canTransition('submitted', 'grade')).toBe(true);
    expect(canTransition('graded', 'grade')).toBe(true);
    expect(canTransition('opened', 'return')).toBe(false);
    expect(canTransition('submitted', 'request_regrade')).toBe(false);
    expect(canTransition('graded', 'request_regrade')).toBe(true);
  });
});

describe('file limits', () => {
  const limits = { allowFiles: true, maxFiles: 2, maxFileMb: 5, fileKinds: ['pdf' as const, 'image' as const] };
  const pdf = { filename: 'a.pdf', mimeType: 'application/pdf', sizeBytes: 1024 };
  it('accepts files within the limits', () => {
    expect(fileLimitErrors([pdf, { ...pdf, filename: 'b.png', mimeType: 'image/png' }], limits)).toEqual([]);
  });
  it('rejects too many, too large and wrong types', () => {
    expect(fileLimitErrors([pdf, pdf, pdf], limits)[0]).toMatch(/up to 2 files/);
    expect(fileLimitErrors([{ ...pdf, sizeBytes: 6 * 1024 * 1024 }], limits)[0]).toMatch(/larger than 5 MB/);
    expect(fileLimitErrors([{ ...pdf, filename: 'x.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }], limits)[0]).toMatch(/isn’t an allowed type/);
    expect(fileLimitErrors([pdf], { ...limits, allowFiles: false })[0]).toMatch(/doesn’t take files/);
  });
  it('treats an empty kind list as any document or image', () => {
    expect(fileLimitErrors([{ ...pdf, mimeType: 'text/csv' }], { ...limits, fileKinds: [] })).toEqual([]);
    expect(acceptFor(['pdf'])).toBe('.pdf');
  });
});
