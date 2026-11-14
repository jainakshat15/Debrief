/**
 * Matching meeting participants to roster students (pure, unit tested).
 *
 * 1. Email: exact match (case-insensitive) → confidence 1.
 * 2. Name: fuzzy similarity (Jaro-Winkler on the normalised full name, plus a token score that handles
 *    "Aarav P", "aarav.patel", "Patel, Aarav", "Aarav's iPhone"). ≥ AUTO_MATCH → matched automatically;
 *    ≥ SUGGEST → suggested, waiting for the teacher to confirm; below → not matched.
 * Each student is matched at most once per participant pass (best scores win), except that the same student may
 * appear as two participants (joined from laptop and phone) when both match by email.
 */
export const AUTO_MATCH = 0.88;
export const SUGGEST = 0.62;

const NOISE = new Set([
  'iphone', 'ipad', 'android', 'galaxy', 'pixel', 'phone', 'mobile', 'laptop', 'pc', 'desktop', 'macbook', 'mac',
  'mr', 'mrs', 'ms', 'dr', 'guest', 'zoom', 'user', 's',
]);

export function normaliseName(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\(.*?\)/g, ' ')
    .replace(/['’]s\b/g, ' ')
    .replace(/[^a-z\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t && !NOISE.has(t))
    .join(' ');
}

/** Jaro-Winkler similarity in [0, 1]. */
export function jaroWinkler(a: string, b: string): number {
  if (a === b) return a.length ? 1 : 0;
  if (!a.length || !b.length) return 0;
  const range = Math.max(0, Math.floor(Math.max(a.length, b.length) / 2) - 1);
  const aMatch = new Array<boolean>(a.length).fill(false);
  const bMatch = new Array<boolean>(b.length).fill(false);
  let matches = 0;
  for (let i = 0; i < a.length; i++) {
    const lo = Math.max(0, i - range);
    const hi = Math.min(b.length - 1, i + range);
    for (let j = lo; j <= hi; j++) {
      if (bMatch[j] || a[i] !== b[j]) continue;
      aMatch[i] = true;
      bMatch[j] = true;
      matches++;
      break;
    }
  }
  if (!matches) return 0;
  let t = 0;
  let k = 0;
  for (let i = 0; i < a.length; i++) {
    if (!aMatch[i]) continue;
    while (!bMatch[k]) k++;
    if (a[i] !== b[k]) t++;
    k++;
  }
  const jaro = (matches / a.length + matches / b.length + (matches - t / 2) / matches) / 3;
  let prefix = 0;
  while (prefix < 4 && a[prefix] === b[prefix]) prefix++;
  return jaro + prefix * 0.1 * (1 - jaro);
}

/** Token score: every token of the shorter name must match a token (or an initial) of the longer one. */
function tokenScore(a: string[], b: string[]): number {
  if (!a.length || !b.length) return 0;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  let total = 0;
  for (const s of short) {
    let best = 0;
    for (const l of long) {
      if (s === l) best = Math.max(best, 1);
      else if (s.length === 1 && l.startsWith(s)) best = Math.max(best, 0.85);
      else if (l.length === 1 && s.startsWith(l)) best = Math.max(best, 0.85);
      else {
        const jw = jaroWinkler(s, l);
        best = Math.max(best, jw >= 0.8 ? jw : 0);
      }
    }
    total += best;
  }
  const coverage = total / short.length;
  // A single matching first name is weaker evidence than a full name.
  return short.length === 1 && long.length > 1 ? coverage * 0.8 : coverage;
}

export function nameSimilarity(a: string, b: string): number {
  const na = normaliseName(a);
  const nb = normaliseName(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  const ta = na.split(' ');
  const tb = nb.split(' ');
  const sortedA = [...ta].sort().join(' ');
  const sortedB = [...tb].sort().join(' ');
  return Math.max(jaroWinkler(na, nb) * 0.95, sortedA === sortedB ? 0.98 : 0, tokenScore(ta, tb));
}

export interface MatchParticipant {
  id: string;
  name: string | null;
  email: string | null;
  isHost: boolean;
  /** A match the teacher confirmed earlier (kept as is). */
  confirmedStudentId?: string | null;
}

export interface MatchStudent {
  studentId: string;
  name: string;
  email: string;
}

export interface MatchResult {
  participantId: string;
  studentId: string | null;
  method: 'email' | 'name' | 'teacher' | null;
  confidence: number | null;
  suggestedStudentId: string | null;
}

export function matchParticipants(
  people: readonly MatchParticipant[],
  roster: readonly MatchStudent[],
): MatchResult[] {
  const results = new Map<string, MatchResult>();
  const taken = new Set<string>();
  const byEmail = new Map(roster.map((s) => [s.email.trim().toLowerCase(), s]));

  for (const p of people) {
    if (p.confirmedStudentId !== undefined && p.confirmedStudentId !== null) {
      results.set(p.id, { participantId: p.id, studentId: p.confirmedStudentId, method: 'teacher', confidence: 1, suggestedStudentId: null });
      taken.add(p.confirmedStudentId);
      continue;
    }
    if (p.isHost) {
      results.set(p.id, { participantId: p.id, studentId: null, method: null, confidence: null, suggestedStudentId: null });
      continue;
    }
    const s = p.email ? byEmail.get(p.email.trim().toLowerCase()) : undefined;
    if (s) {
      results.set(p.id, { participantId: p.id, studentId: s.studentId, method: 'email', confidence: 1, suggestedStudentId: null });
      taken.add(s.studentId);
    }
  }

  const candidates: { p: MatchParticipant; s: MatchStudent; score: number }[] = [];
  for (const p of people) {
    if (results.has(p.id) || !p.name) continue;
    for (const s of roster) {
      const score = nameSimilarity(p.name, s.name);
      if (score >= SUGGEST) candidates.push({ p, s, score });
    }
  }
  candidates.sort((x, y) => y.score - x.score);
  for (const { p, s, score } of candidates) {
    if (results.has(p.id) || taken.has(s.studentId)) continue;
    const confidence = Math.round(score * 100) / 100;
    if (score >= AUTO_MATCH) {
      results.set(p.id, { participantId: p.id, studentId: s.studentId, method: 'name', confidence, suggestedStudentId: null });
      taken.add(s.studentId);
    } else {
      results.set(p.id, { participantId: p.id, studentId: null, method: null, confidence, suggestedStudentId: s.studentId });
    }
  }
  return people.map(
    (p) => results.get(p.id) ?? { participantId: p.id, studentId: null, method: null, confidence: null, suggestedStudentId: null },
  );
}

// ---------------------------------------------------------------- status rules

/** Joined more than this after the start → late. */
export const LATE_AFTER_SEC = 5 * 60;
/** Left more than this before the end → left early. */
export const LEFT_EARLY_SEC = 10 * 60;

export interface PresenceInput {
  /** Seconds after the class start of the first join (null = never joined). */
  joinedAfterSec: number | null;
  /** Seconds before the end of the recording when they last left (0 = stayed to the end). */
  leftBeforeEndSec: number | null;
}

export function deriveStatus(input: PresenceInput): { status: 'present' | 'late' | 'absent'; leftEarly: boolean } {
  if (input.joinedAfterSec === null) return { status: 'absent', leftEarly: false };
  return {
    status: input.joinedAfterSec > LATE_AFTER_SEC ? 'late' : 'present',
    leftEarly: (input.leftBeforeEndSec ?? 0) > LEFT_EARLY_SEC,
  };
}

export interface RateCounts {
  present: number;
  late: number;
  absent: number;
  excused: number;
}

/** Attendance rate: (present + late) / everyone expected, as a whole percent. */
export function attendanceRate(c: RateCounts): { attended: number; total: number; rate: number } {
  const attended = c.present + c.late;
  const total = c.present + c.late + c.absent + c.excused;
  return { attended, total, rate: total ? Math.round((attended / total) * 100) : 0 };
}
