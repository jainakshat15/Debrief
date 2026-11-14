/**
 * Quiz auto-grading (pure, isomorphic).
 *
 * - single / true_false: right when exactly the one correct option is picked.
 * - multi: right when the picked set equals the correct set (no partial credit).
 * - short: right when the typed answer matches an accepted answer, ignoring case, surrounding spaces, repeated spaces
 *   and trailing punctuation.
 * - numeric: right when the number is within ± tolerance of the answer (commas as thousands separators are ignored).
 * - long: never auto-graded. A non-empty answer is `pending` until the teacher gives marks; an empty one scores 0.
 */
import { addToScores, type ScoresByDifficulty } from '@/features/difficulty/lib';

export type QuestionKind = 'single' | 'multi' | 'true_false' | 'short' | 'numeric' | 'long';

export interface GradableQuestion {
  id: string;
  kind: QuestionKind;
  options: readonly string[];
  correctIndexes: readonly number[];
  acceptedAnswers: readonly string[];
  numericAnswer: number | null;
  tolerance: number;
  marks: number;
  difficulty: string | null;
}

export interface GivenAnswer {
  questionId: string;
  selected?: number[];
  text?: string;
  usedSec?: number;
  timedOut?: boolean;
}

export interface GradedAnswer extends GivenAnswer {
  correct: boolean;
  earned: number;
  pending?: boolean;
  feedback?: string;
}

export function normalizeText(value: string): string {
  return value
    .normalize('NFKC')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[.!?;,]+$/u, '')
    .trim();
}

export function parseNumber(value: string): number | null {
  const cleaned = value.trim().replace(/(\d),(?=\d{3}\b)/g, '$1').replace(/\s+/g, '');
  if (!/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(cleaned)) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

/** True when the answer has something in it (used for "unanswered" counts). */
export function isAnswered(kind: QuestionKind, answer: GivenAnswer | undefined): boolean {
  if (!answer) return false;
  if (kind === 'short' || kind === 'numeric' || kind === 'long') return !!answer.text?.trim();
  return (answer.selected?.length ?? 0) > 0;
}

export function gradeAnswer(question: GradableQuestion, answer: GivenAnswer | undefined): GradedAnswer {
  const base: GivenAnswer = answer ?? { questionId: question.id };
  const result = (correct: boolean): GradedAnswer => ({
    ...base,
    questionId: question.id,
    correct,
    earned: correct ? question.marks : 0,
  });
  switch (question.kind) {
    case 'single':
    case 'true_false': {
      const picked = base.selected ?? [];
      return result(picked.length === 1 && picked[0] === question.correctIndexes[0]);
    }
    case 'multi': {
      const picked = new Set(base.selected ?? []);
      const want = new Set(question.correctIndexes);
      return result(want.size > 0 && picked.size === want.size && [...want].every((i) => picked.has(i)));
    }
    case 'short': {
      const given = normalizeText(base.text ?? '');
      return result(given.length > 0 && question.acceptedAnswers.some((a) => normalizeText(a) === given));
    }
    case 'numeric': {
      const given = parseNumber(base.text ?? '');
      if (given === null || question.numericAnswer === null) return result(false);
      return result(Math.abs(given - question.numericAnswer) <= Math.abs(question.tolerance) + 1e-9);
    }
    case 'long': {
      if (!base.text?.trim()) return result(false);
      return { ...base, questionId: question.id, correct: false, earned: 0, pending: true };
    }
  }
}

/** A long answer counts as right (for "correct" counts and score by difficulty) at half marks or more. */
export function manualCorrect(earned: number, marks: number): boolean {
  return marks > 0 ? earned >= marks / 2 : true;
}

export interface AttemptScore {
  answers: GradedAnswer[];
  score: number;
  maxScore: number;
  correctCount: number;
  questionCount: number;
  needsGrading: boolean;
  byDifficulty: ScoresByDifficulty;
}

/**
 * Grades every question (in quiz order). Already-graded long answers (not pending, with earned marks set by the
 * teacher) keep their marks so re-scoring after manual grading is stable.
 */
export function scoreAttempt(
  questions: readonly GradableQuestion[],
  given: readonly (GivenAnswer | GradedAnswer)[],
): AttemptScore {
  const byId = new Map(given.map((a) => [a.questionId, a]));
  let score = 0;
  let maxScore = 0;
  let correctCount = 0;
  let needsGrading = false;
  let byDifficulty: ScoresByDifficulty = {};
  const answers: GradedAnswer[] = [];
  for (const q of questions) {
    maxScore += q.marks;
    const prior = byId.get(q.id);
    let graded: GradedAnswer;
    if (q.kind === 'long' && prior && 'earned' in prior && prior.pending === false) {
      const earned = Math.max(0, Math.min(q.marks, prior.earned));
      graded = { ...prior, earned, correct: manualCorrect(earned, q.marks), pending: false };
    } else {
      graded = gradeAnswer(q, prior);
    }
    answers.push(graded);
    if (graded.pending) {
      needsGrading = true;
      continue;
    }
    score += graded.earned;
    if (graded.correct) correctCount += 1;
    byDifficulty = addToScores(byDifficulty, q.difficulty, graded.correct);
  }
  return {
    answers,
    score: round2(score),
    maxScore,
    correctCount,
    questionCount: questions.length,
    needsGrading,
    byDifficulty,
  };
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** Percentage (0–100, rounded) or null when there is nothing to score. */
export function percentOf(score: number | null, maxScore: number | null): number | null {
  if (score === null || maxScore === null || maxScore <= 0) return null;
  return Math.round((score / maxScore) * 100);
}
