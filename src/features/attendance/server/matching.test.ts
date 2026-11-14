import { describe, expect, it } from 'vitest';
import { attendanceRate, deriveStatus, matchParticipants, nameSimilarity, normaliseName } from './matching';

const roster = [
  { studentId: 'stu_aarav', name: 'Aarav Patel', email: 'aarav.patel@student.example' },
  { studentId: 'stu_sneha', name: 'Sneha Iyer', email: 'sneha.iyer@student.example' },
  { studentId: 'stu_rohan', name: 'Rohan Gupta', email: 'rohan.gupta@student.example' },
  { studentId: 'stu_riya', name: 'Riya Desai', email: 'riya@student.example' },
];

describe('name matching', () => {
  it('normalises device suffixes, punctuation and accents', () => {
    expect(normaliseName("Aarav's iPhone")).toBe('aarav');
    expect(normaliseName('SNEHA IYER (she/her)')).toBe('sneha iyer');
    expect(normaliseName('Zoë Khan')).toBe('zoe khan');
  });

  it('scores close names high and different names low', () => {
    expect(nameSimilarity('Aarav Patel', 'aarav patel')).toBe(1);
    expect(nameSimilarity('Patel Aarav', 'Aarav Patel')).toBeGreaterThan(0.95);
    expect(nameSimilarity('Aarav P', 'Aarav Patel')).toBeGreaterThan(0.85);
    expect(nameSimilarity('Arav Patel', 'Aarav Patel')).toBeGreaterThan(0.88);
    expect(nameSimilarity('Kabir Singh', 'Aarav Patel')).toBeLessThan(0.62);
  });
});

describe('matchParticipants', () => {
  it('matches by email first, then by name, and leaves the host out', () => {
    const res = matchParticipants(
      [
        { id: 'p1', name: 'Priya Sharma', email: null, isHost: true },
        { id: 'p2', name: 'Some Laptop', email: 'SNEHA.IYER@student.example', isHost: false },
        { id: 'p3', name: 'Aarav Patel', email: null, isHost: false },
        { id: 'p4', name: 'Guest 4821', email: null, isHost: false },
      ],
      roster,
    );
    expect(res.find((r) => r.participantId === 'p1')).toMatchObject({ studentId: null, method: null });
    expect(res.find((r) => r.participantId === 'p2')).toMatchObject({ studentId: 'stu_sneha', method: 'email', confidence: 1 });
    expect(res.find((r) => r.participantId === 'p3')).toMatchObject({ studentId: 'stu_aarav', method: 'name' });
    expect(res.find((r) => r.participantId === 'p4')).toMatchObject({ studentId: null, suggestedStudentId: null });
  });

  it('suggests (does not auto-match) a weak name match', () => {
    const res = matchParticipants([{ id: 'p1', name: 'Rohan', email: null, isHost: false }], roster);
    expect(res[0]).toMatchObject({ studentId: null, suggestedStudentId: 'stu_rohan' });
    expect(res[0]?.confidence).toBeGreaterThanOrEqual(0.62);
  });

  it('keeps a teacher-confirmed match and never gives one student to two people by name', () => {
    const res = matchParticipants(
      [
        { id: 'p1', name: 'R. Desai', email: null, isHost: false, confirmedStudentId: 'stu_riya' },
        { id: 'p2', name: 'Riya Desai', email: null, isHost: false },
      ],
      roster,
    );
    expect(res[0]).toMatchObject({ studentId: 'stu_riya', method: 'teacher' });
    expect(res[1]?.studentId).toBeNull();
  });
});

describe('status rules', () => {
  it('derives present, late, absent and left early', () => {
    expect(deriveStatus({ joinedAfterSec: null, leftBeforeEndSec: null })).toEqual({ status: 'absent', leftEarly: false });
    expect(deriveStatus({ joinedAfterSec: 60, leftBeforeEndSec: 0 })).toEqual({ status: 'present', leftEarly: false });
    expect(deriveStatus({ joinedAfterSec: 840, leftBeforeEndSec: 0 }).status).toBe('late');
    expect(deriveStatus({ joinedAfterSec: 0, leftBeforeEndSec: 1200 }).leftEarly).toBe(true);
  });

  it('computes the attendance rate', () => {
    expect(attendanceRate({ present: 6, late: 1, absent: 1, excused: 0 })).toEqual({ attended: 7, total: 8, rate: 88 });
    expect(attendanceRate({ present: 0, late: 0, absent: 0, excused: 0 }).rate).toBe(0);
  });
});
