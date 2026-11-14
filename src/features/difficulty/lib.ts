/**
 * Difficulty levels: pure helpers shared by quizzes, content items, assignments and insights (isomorphic, no I/O).
 *
 * - Three levels everywhere (easy / medium / hard). "Mixed" is only a generation choice (spread easy → hard).
 * - A quiz never stores its own level: it shows its mix ("4 easy · 4 medium · 2 hard") and an overall level worked out
 *   from its questions.
 * - "Balance difficulty" re-levels questions to about 30 % easy, 40 % medium, 30 % hard with the fewest changes that
 *   keep the teacher's relative order.
 */

export const DIFFICULTY_LEVELS = ['easy', 'medium', 'hard'] as const;
export type DifficultyLevel = (typeof DIFFICULTY_LEVELS)[number];
export type DifficultyChoice = DifficultyLevel | 'mixed';

export const DIFFICULTY_LABELS: Record<DifficultyLevel, string> = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };
const RANK: Record<DifficultyLevel, number> = { easy: 1, medium: 2, hard: 3 };

export function isDifficultyLevel(value: unknown): value is DifficultyLevel {
  return value === 'easy' || value === 'medium' || value === 'hard';
}

/** A valid level from a value (`mixed`, null and junk → null). */
export function levelOf(value: unknown): DifficultyLevel | null {
  return isDifficultyLevel(value) ? value : null;
}

export interface DifficultyMixCounts {
  easy: number;
  medium: number;
  hard: number;
  /** Questions without a level. */
  none: number;
}

/** Counts per level. */
export function mixOf(items: readonly { difficulty?: string | null }[]): DifficultyMixCounts {
  const mix: DifficultyMixCounts = { easy: 0, medium: 0, hard: 0, none: 0 };
  for (const item of items) mix[levelOf(item.difficulty) ?? 'none'] += 1;
  return mix;
}

/** "4 easy · 4 medium · 2 hard" (empty string when nothing has a level). */
export function mixText(mix: DifficultyMixCounts): string {
  return DIFFICULTY_LEVELS.filter((l) => mix[l] > 0)
    .map((l) => `${mix[l]} ${l}`)
    .join(' · ');
}

/** Overall level of a set of questions from the average rank (null when none has a level). */
export function overallLevel(items: readonly { difficulty?: string | null }[]): DifficultyLevel | null {
  const levels = items.map((i) => levelOf(i.difficulty)).filter((l): l is DifficultyLevel => l !== null);
  if (levels.length === 0) return null;
  const avg = levels.reduce((s, l) => s + RANK[l], 0) / levels.length;
  return avg < 1.6 ? 'easy' : avg > 2.4 ? 'hard' : 'medium';
}

/** `n` levels ordered easy → hard, about 30 / 40 / 30. One question is medium. */
export function spread(n: number): DifficultyLevel[] {
  if (n <= 0) return [];
  if (n === 1) return ['medium'];
  const easy = Math.round(n * 0.3);
  const hard = Math.round(n * 0.3);
  const medium = Math.max(0, n - easy - hard);
  return [
    ...Array<DifficultyLevel>(easy).fill('easy'),
    ...Array<DifficultyLevel>(medium).fill('medium'),
    ...Array<DifficultyLevel>(n - easy - medium).fill('hard'),
  ];
}

/** `n` levels for a generation choice: one level for all, or a spread for `mixed`. */
export function assignLevels(n: number, choice: DifficultyChoice | null | undefined): DifficultyLevel[] {
  return isDifficultyLevel(choice) ? Array<DifficultyLevel>(n).fill(choice) : spread(n);
}

/** The target mix for `n` questions. */
export function targetMix(n: number): DifficultyMixCounts {
  return mixOf(spread(n).map((difficulty) => ({ difficulty })));
}

export function isBalanced(items: readonly { difficulty?: string | null }[]): boolean {
  const mix = mixOf(items);
  const want = targetMix(items.length);
  return mix.none === 0 && DIFFICULTY_LEVELS.every((l) => mix[l] === want[l]);
}

/**
 * New levels (same order as `items`) that reach the 30 / 40 / 30 target. Keeps the teacher's relative order:
 * items are ranked by their current level (unset counts as medium) then position, and handed the target levels in
 * that order — so the easiest questions stay easiest.
 */
export function balanceLevels(items: readonly { difficulty?: string | null }[]): DifficultyLevel[] {
  const want = spread(items.length);
  const ranked = items
    .map((item, index) => ({ index, rank: RANK[levelOf(item.difficulty) ?? 'medium'] }))
    .sort((a, b) => a.rank - b.rank || a.index - b.index);
  const out = Array<DifficultyLevel>(items.length).fill('medium');
  ranked.forEach((r, k) => {
    out[r.index] = want[k] ?? 'medium';
  });
  return out;
}

/** How many items `balanceLevels` would change. */
export function balanceChanges(items: readonly { difficulty?: string | null }[]): number {
  const next = balanceLevels(items);
  return items.reduce((n, item, i) => n + (levelOf(item.difficulty) === next[i] ? 0 : 1), 0);
}

/** Moves every level one step easier (-1) or harder (+1), clamped. Unset becomes medium first. */
export function shiftLevel(level: string | null | undefined, step: -1 | 1): DifficultyLevel {
  const rank = RANK[levelOf(level) ?? 'medium'] + step;
  return rank <= 1 ? 'easy' : rank >= 3 ? 'hard' : 'medium';
}

// ---------------------------------------------------------------- score by difficulty

export interface LevelScore {
  right: number;
  total: number;
}
export type ScoresByDifficulty = Partial<Record<DifficultyLevel, LevelScore>>;

/** Adds one graded answer to a running score-by-difficulty (questions without a level are skipped). */
export function addToScores(
  scores: ScoresByDifficulty,
  difficulty: string | null | undefined,
  correct: boolean,
): ScoresByDifficulty {
  const level = levelOf(difficulty);
  if (!level) return scores;
  const cur = scores[level] ?? { right: 0, total: 0 };
  return { ...scores, [level]: { right: cur.right + (correct ? 1 : 0), total: cur.total + 1 } };
}

export function mergeScores(a: ScoresByDifficulty, b: ScoresByDifficulty): ScoresByDifficulty {
  const out: ScoresByDifficulty = { ...a };
  for (const level of DIFFICULTY_LEVELS) {
    const x = b[level];
    if (!x) continue;
    const cur = out[level] ?? { right: 0, total: 0 };
    out[level] = { right: cur.right + x.right, total: cur.total + x.total };
  }
  return out;
}

export function hasScores(scores: ScoresByDifficulty | null | undefined): boolean {
  return !!scores && DIFFICULTY_LEVELS.some((l) => (scores[l]?.total ?? 0) > 0);
}

export function pct(score: LevelScore): number {
  return score.total ? Math.round((score.right / score.total) * 100) : 0;
}
