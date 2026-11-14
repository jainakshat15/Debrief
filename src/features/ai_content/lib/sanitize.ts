/**
 * Repairs AI output before it reaches a teacher (pure). The gateway already validates the JSON shape (with one repair
 * retry); this fixes what a schema can't: out-of-range answers, duplicate or empty options, single-answer questions
 * with several answers, missing levels, topic names instead of ids. Questions that can't be fixed are dropped.
 */
import { assignLevels, levelOf, type DifficultyChoice } from '@/features/difficulty/lib';
import type { QuestionData } from '@/features/quizzes/schemas';
import type { AiQuestion } from '../schemas';

export interface SanitizeOptions {
  /** Max questions to keep. */
  count: number;
  /** Requested level ("mixed" or null = keep the AI's, filling gaps with a spread). */
  difficulty: DifficultyChoice | null | undefined;
  /** Whether difficulty is on for the teacher (when off, levels are not set). */
  difficultyOn: boolean;
  /** Topics the AI may refer to by name. */
  topics: readonly { id: string; name: string }[];
}

const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();

function dedupe(options: string[]): { options: string[]; map: Map<number, number> } {
  const out: string[] = [];
  const map = new Map<number, number>();
  options.forEach((o, i) => {
    const v = clean(o);
    if (!v) return;
    const existing = out.findIndex((x) => x.toLowerCase() === v.toLowerCase());
    if (existing >= 0) {
      map.set(i, existing);
      return;
    }
    map.set(i, out.length);
    out.push(v);
  });
  return { options: out, map };
}

function topicIdFor(name: string | null, topics: SanitizeOptions['topics']): string | null {
  const n = clean(name).toLowerCase();
  if (!n) return topics.length === 1 ? (topics[0]?.id ?? null) : null;
  return (
    topics.find((t) => t.name.toLowerCase() === n)?.id ??
    topics.find((t) => n.includes(t.name.toLowerCase()) || t.name.toLowerCase().includes(n))?.id ??
    null
  );
}

/** One question, repaired, or null when it can't be used. */
export function sanitizeQuestion(q: AiQuestion, topics: SanitizeOptions['topics']): QuestionData | null {
  const prompt = clean(q.prompt);
  if (!prompt) return null;
  const base: QuestionData = {
    kind: q.kind,
    prompt,
    options: [],
    correctIndexes: [],
    acceptedAnswers: [],
    numericAnswer: null,
    tolerance: 0,
    marks: q.kind === 'long' ? 5 : 1,
    explanation: clean(q.explanation) || null,
    hint: null,
    timeLimitSec: null,
    difficulty: levelOf(q.difficulty),
    topicId: topicIdFor(q.topic, topics),
    section: null,
  };
  switch (q.kind) {
    case 'true_false': {
      // Accept either index form or "True"/"False" options in any order.
      const opts = q.options.map((o) => clean(o).toLowerCase());
      let idx = q.correctIndexes[0];
      if (idx === undefined || idx < 0 || idx > 1) return null;
      if (opts.length === 2 && opts[0] === 'false' && opts[1] === 'true') idx = idx === 0 ? 1 : 0;
      return { ...base, options: ['True', 'False'], correctIndexes: [idx] };
    }
    case 'single':
    case 'multi': {
      const { options, map } = dedupe(q.options);
      if (options.length < 2) return null;
      const correct = [
        ...new Set(q.correctIndexes.flatMap((i) => (map.has(i) ? [map.get(i) as number] : []))),
      ].sort((a, b) => a - b);
      if (correct.length === 0) return null;
      if (q.kind === 'single' && correct.length > 1) {
        // Several "correct" answers on a one-answer question: make it a several-answers question.
        return { ...base, kind: 'multi', options, correctIndexes: correct };
      }
      return { ...base, options, correctIndexes: correct };
    }
    case 'short': {
      const accepted = [...new Set(q.acceptedAnswers.map(clean).filter(Boolean))];
      if (!accepted.length) return null;
      return { ...base, acceptedAnswers: accepted };
    }
    case 'numeric': {
      if (q.numericAnswer === null || !Number.isFinite(q.numericAnswer)) return null;
      return { ...base, numericAnswer: q.numericAnswer, tolerance: Math.abs(q.tolerance ?? 0) };
    }
    case 'long':
      return base;
  }
}

/** All questions, repaired; levels applied per the request. */
export function sanitizeQuestions(
  raw: readonly AiQuestion[],
  options: SanitizeOptions,
): { questions: QuestionData[]; dropped: number } {
  const kept = raw.flatMap((q) => sanitizeQuestion(q, options.topics) ?? []).slice(0, options.count);
  const levels = assignLevels(kept.length, options.difficulty ?? 'mixed');
  const questions = kept.map((q, i) => {
    if (!options.difficultyOn) return { ...q, difficulty: null };
    const forced = levelOf(options.difficulty);
    return { ...q, difficulty: forced ?? q.difficulty ?? levels[i] ?? 'medium' };
  });
  return { questions, dropped: raw.length - kept.length };
}

/** Splits `n` items over topics by weight (largest remainder). Same as the prototype's weightage sliders. */
export function distribute(
  n: number,
  topicIds: readonly string[],
  weights: Record<string, number> | undefined,
): { id: string; n: number }[] {
  if (!topicIds.length) return [];
  const w = topicIds.map((id) => Math.max(0, weights?.[id] ?? 1));
  const total = w.reduce((a, b) => a + b, 0);
  const alloc = topicIds.map((id, i) => {
    const exact = total ? (n * (w[i] ?? 0)) / total : n / topicIds.length;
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

/** Non-empty trimmed text lists (flashcards, sections, problems). */
export function cleanList<T>(items: readonly T[], keep: (item: T) => boolean, max: number): T[] {
  return items.filter(keep).slice(0, max);
}
