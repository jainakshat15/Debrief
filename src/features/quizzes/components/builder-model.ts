/**
 * Quiz builder state helpers (pure, client-safe): blank questions per kind, changing a question's kind while keeping
 * what still fits, and building the preview attempt the student runner understands.
 */
import type { DifficultyLevel } from '@/features/difficulty';
import type { GradableQuestion } from '../lib/grading';
import { attemptDeadline, questionLimits, type TimerSettings } from '../lib/timer';
import type { QuestionData, QuestionKindKey, QuizSettings } from '../schemas';
import type { AttemptView, TakingQuestion } from '../server/attempts';

/** A question while editing: `key` is stable in the UI, `id` is the saved id (if any). */
export type DraftQuestion = QuestionData & { key: string };

let counter = 0;
export function newKey(): string {
  counter += 1;
  return `q${Date.now().toString(36)}${counter.toString(36)}`;
}

export function blankQuestion(
  kind: QuestionKindKey,
  defaults: { topicId?: string | null; difficulty?: DifficultyLevel | null } = {},
): DraftQuestion {
  const base: DraftQuestion = {
    key: newKey(),
    id: null,
    kind,
    prompt: '',
    options: [],
    correctIndexes: [],
    acceptedAnswers: [],
    numericAnswer: null,
    tolerance: 0,
    marks: kind === 'long' ? 5 : 1,
    explanation: '',
    hint: null,
    timeLimitSec: null,
    difficulty: defaults.difficulty ?? 'medium',
    topicId: defaults.topicId ?? null,
    section: null,
  };
  if (kind === 'true_false') return { ...base, options: ['True', 'False'], correctIndexes: [0] };
  if (kind === 'single') return { ...base, options: ['', '', '', ''], correctIndexes: [0] };
  if (kind === 'multi') return { ...base, options: ['', '', '', ''], correctIndexes: [] };
  return base;
}

/** Switches a question's kind, keeping the prompt, explanation, marks, timer, topic and level (prototype rule). */
export function changeKind(old: DraftQuestion, kind: QuestionKindKey): DraftQuestion {
  const next = blankQuestion(kind, { topicId: old.topicId, difficulty: old.difficulty ?? null });
  const kept: DraftQuestion = {
    ...next,
    key: old.key,
    id: old.id,
    prompt: old.prompt,
    explanation: old.explanation,
    hint: old.hint,
    marks: kind === 'long' && old.kind !== 'long' ? Math.max(old.marks, 1) : old.marks,
    timeLimitSec: old.timeLimitSec,
    section: old.section,
  };
  const hadOptions = (old.kind === 'single' || old.kind === 'multi') && old.options.length > 0;
  if ((kind === 'single' || kind === 'multi') && hadOptions) {
    kept.options = [...old.options];
    kept.correctIndexes =
      kind === 'single'
        ? [old.correctIndexes[0] ?? 0]
        : old.kind === 'single'
          ? [...old.correctIndexes]
          : old.correctIndexes;
  }
  if (kind === 'short' && old.kind === 'single') {
    const right = old.options[old.correctIndexes[0] ?? -1];
    if (right?.trim()) kept.acceptedAnswers = [right.trim()];
  }
  if (kind === 'numeric' && old.kind === 'short') {
    const n = Number(old.acceptedAnswers[0]);
    if (Number.isFinite(n)) kept.numericAnswer = n;
  }
  return kept;
}

export function duplicate(q: DraftQuestion): DraftQuestion {
  return {
    ...q,
    key: newKey(),
    id: null,
    options: [...q.options],
    correctIndexes: [...q.correctIndexes],
    acceptedAnswers: [...q.acceptedAnswers],
  };
}

export function withKeys(questions: readonly QuestionData[]): DraftQuestion[] {
  return questions.map((q) => ({ ...q, key: newKey(), explanation: q.explanation ?? '' }));
}

/** What gets sent to the server (keys dropped). */
export function toInput(q: DraftQuestion): QuestionData {
  const { key: _key, ...rest } = q;
  return rest;
}

/** A client-side attempt for "Preview as a student" (nothing is saved). */
export function previewAttempt(
  title: string,
  instructions: string | null,
  settings: QuizSettings,
  questions: readonly DraftQuestion[],
  showDifficulty: boolean,
): { view: AttemptView; key: GradableQuestion[] } {
  const now = new Date();
  const timer: TimerSettings = settings;
  const timed = questions.map((q) => ({ timeLimitSec: q.timeLimitSec ?? null }));
  const limits = questionLimits(timer, timed);
  const deadline = attemptDeadline(timer, timed, now, null);
  const perQuestion = settings.timerMode === 'question' || settings.timerMode === 'both';
  const taking: TakingQuestion[] = questions.map((q, i) => {
    const options = q.kind === 'true_false' ? ['True', 'False'] : q.options;
    return {
      id: q.key,
      kind: q.kind,
      prompt: q.prompt || `Question ${i + 1}`,
      options: options.flatMap((label, index) => (label.trim() ? [{ index, label }] : [])),
      marks: q.marks,
      difficulty: showDifficulty ? (q.difficulty ?? null) : null,
      hint: q.hint ?? null,
      section: q.section ?? null,
      timeLimitSec: limits[i] ?? settings.perQuestionSec,
    };
  });
  const view: AttemptView = {
    attemptId: 'preview',
    itemId: 'preview',
    title: title.trim() || 'Untitled quiz',
    instructions,
    status: 'in_progress',
    timerMode: settings.timerMode,
    serverNow: now.toISOString(),
    startedAt: now.toISOString(),
    deadlineAt: deadline?.toISOString() ?? null,
    position: perQuestion
      ? {
          index: 0,
          endsAt: new Date(now.getTime() + (limits[0] ?? settings.perQuestionSec) * 1000).toISOString(),
        }
      : null,
    questions: taking,
    answers: [],
    showDifficulty,
  };
  const key: GradableQuestion[] = questions.map((q) => ({
    id: q.key,
    kind: q.kind,
    options: q.kind === 'true_false' ? ['True', 'False'] : q.options,
    correctIndexes: q.correctIndexes,
    acceptedAnswers: q.acceptedAnswers,
    numericAnswer: q.numericAnswer ?? null,
    tolerance: q.tolerance,
    marks: q.marks,
    difficulty: q.difficulty ?? null,
  }));
  return { view, key };
}

/** Splits `n` questions over topics by weight (largest remainder), like the prototype's weightage sliders. */
export function distribute(
  n: number,
  ids: readonly string[],
  weights: Record<string, number>,
): { id: string; n: number }[] {
  if (!ids.length) return [];
  const w = ids.map((id) => Math.max(0, weights[id] ?? 1));
  const total = w.reduce((a, b) => a + b, 0);
  const alloc = ids.map((id, i) => {
    const exact = total ? (n * (w[i] ?? 0)) / total : n / ids.length;
    return { id, exact, n: Math.floor(exact) };
  });
  let rem = n - alloc.reduce((s, a) => s + a.n, 0);
  for (const a of [...alloc].sort((x, y) => y.exact - y.n - (x.exact - x.n))) {
    if (rem <= 0) break;
    a.n += 1;
    rem -= 1;
  }
  return alloc.map(({ id, n: k }) => ({ id, n: k }));
}
