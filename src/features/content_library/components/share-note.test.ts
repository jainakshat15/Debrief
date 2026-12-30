import { describe, expect, it } from 'vitest';
import { shareNote } from './types';

const now = Date.parse('2027-01-01T00:00:00Z');
const later = '2027-01-05T12:30:00.000Z';
const note = (quiz: boolean, ...shares: { opensAt: string | null; dueAt: string | null }[]) =>
  shareNote(quiz, shares, 'Asia/Kolkata', now);

describe('shareNote', () => {
  it('gives a coming date when it is the same for everyone', () => {
    expect(note(true, { opensAt: null, dueAt: later })).toMatch(
      /^A quiz for you on Debrief\. Closes 5 Jan, 6:00 pm\.$/i,
    );
    expect(note(false, { opensAt: later, dueAt: null })).toMatch(/Opens 5 Jan/);
  });

  it('leaves out dates that differ or have passed', () => {
    const plain = 'New class material for you on Debrief.';
    expect(note(false, { opensAt: null, dueAt: later }, { opensAt: null, dueAt: null })).toBe(plain);
    expect(note(false, { opensAt: null, dueAt: '2026-12-01T00:00:00.000Z' })).toBe(plain);
  });
});
