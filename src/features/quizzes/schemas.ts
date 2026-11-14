import { z } from 'zod';
import type { IdPrefix } from '@/lib/ids';
import { zId } from '@/lib/validation';

/** Zod schemas shared by the quiz builder, the taking flow and the quizzes actions. Isomorphic. */

const id = (prefix: IdPrefix) => zId(prefix);

export const QUESTION_KIND_LABELS = {
  single: 'One answer',
  multi: 'Several answers',
  true_false: 'True or false',
  short: 'Short answer',
  numeric: 'Number',
  long: 'Long answer',
} as const;
export type QuestionKindKey = keyof typeof QUESTION_KIND_LABELS;
export const QUESTION_KINDS_ORDER = Object.keys(QUESTION_KIND_LABELS) as QuestionKindKey[];

/** Hint shown under each question while taking the quiz. */
export const QUESTION_KIND_HINTS: Record<QuestionKindKey, string> = {
  single: 'Pick one answer.',
  multi: 'Pick every correct answer.',
  true_false: 'Pick true or false.',
  short: 'Type a short answer.',
  numeric: 'Type a number.',
  long: 'Write your answer. Your teacher will mark it.',
};

export const questionSchema = z.object({
  /** Existing question id (kept so attempts stay linked); omit for new questions. */
  id: id('qq').nullable().optional(),
  /** Client-side key while editing (ignored by the server). */
  key: z.string().max(64).optional(),
  kind: z.enum(['single', 'multi', 'true_false', 'short', 'numeric', 'long']),
  prompt: z.string().trim().max(5_000, 'Keep the question under 5,000 characters'),
  options: z.array(z.string().trim().max(1_000)).max(10, 'At most 10 options').default([]),
  correctIndexes: z.array(z.number().int().min(0).max(9)).max(10).default([]),
  acceptedAnswers: z.array(z.string().trim().max(500)).max(20).default([]),
  numericAnswer: z.number().finite().nullable().optional(),
  tolerance: z.number().finite().min(0).max(1e9).default(0),
  marks: z.number().int().min(0, 'Marks can’t be negative').max(100, 'At most 100 marks'),
  explanation: z.string().trim().max(5_000).nullable().optional(),
  hint: z.string().trim().max(1_000).nullable().optional(),
  timeLimitSec: z.number().int().min(5, 'At least 5 seconds').max(3_600).nullable().optional(),
  difficulty: z.enum(['easy', 'medium', 'hard']).nullable().optional(),
  topicId: id('top').nullable().optional(),
  section: z.string().trim().max(120).nullable().optional(),
});
export type QuestionInput = z.input<typeof questionSchema>;
export type QuestionData = z.output<typeof questionSchema>;

/** Drops empty options and re-maps correct indexes; fixes true/false options. Pure. */
export function normalizeQuestion(q: QuestionData): QuestionData {
  if (q.kind === 'true_false') {
    const c = q.correctIndexes[0] === 1 ? 1 : 0;
    return { ...q, options: ['True', 'False'], correctIndexes: [c], acceptedAnswers: [], numericAnswer: null };
  }
  if (q.kind === 'short') {
    return {
      ...q,
      options: [],
      correctIndexes: [],
      numericAnswer: null,
      acceptedAnswers: q.acceptedAnswers.map((a) => a.trim()).filter(Boolean),
    };
  }
  if (q.kind === 'numeric') return { ...q, options: [], correctIndexes: [], acceptedAnswers: [] };
  if (q.kind === 'long') return { ...q, options: [], correctIndexes: [], acceptedAnswers: [], numericAnswer: null };
  const keep = q.options.map((o, i) => ({ o: o.trim(), i })).filter((x) => x.o);
  const map = new Map(keep.map((x, k) => [x.i, k]));
  const correct = [...new Set(q.correctIndexes.flatMap((i) => (map.has(i) ? [map.get(i) as number] : [])))].sort(
    (a, b) => a - b,
  );
  return {
    ...q,
    options: keep.map((x) => x.o),
    correctIndexes: q.kind === 'single' ? correct.slice(0, 1) : correct,
    acceptedAnswers: [],
    numericAnswer: null,
  };
}

/** The builder's per-question problem (null when fine). Same wording as the prototype. */
export function questionProblem(q: QuestionData): string | null {
  const n = normalizeQuestion(q);
  if (!n.prompt.trim()) return 'Write the question.';
  switch (n.kind) {
    case 'short':
      return n.acceptedAnswers.length ? null : 'Add at least one accepted answer.';
    case 'numeric':
      return n.numericAnswer === null || n.numericAnswer === undefined ? 'Enter the correct number.' : null;
    case 'long':
    case 'true_false':
      return null;
    case 'single':
      if (n.options.length < 2) return 'Add at least two options.';
      return n.correctIndexes.length === 1 ? null : 'Mark the correct option.';
    case 'multi':
      if (n.options.length < 2) return 'Add at least two options.';
      return n.correctIndexes.length ? null : 'Tick at least one correct option.';
  }
}

export const quizSettingsSchema = z.object({
  timerMode: z.enum(['none', 'quiz', 'question', 'both']).default('none'),
  quizMinutes: z.number().int().min(1, 'At least 1 minute').max(600, 'At most 600 minutes').default(10),
  perQuestionSec: z.number().int().min(5, 'At least 5 seconds').max(3_600).default(45),
  shuffleQuestions: z.boolean().default(false),
  shuffleOptions: z.boolean().default(false),
  attemptsAllowed: z.number().int().min(0).max(20).default(1),
  showResults: z.enum(['immediately', 'after_due', 'never']).default('immediately'),
  passMarkPct: z.number().int().min(0).max(100).nullable().optional(),
});
export type QuizSettingsInput = z.input<typeof quizSettingsSchema>;
export type QuizSettings = z.output<typeof quizSettingsSchema>;

export const saveQuizSchema = z
  .object({
    itemId: id('cnt').nullable().optional(),
    title: z.string().trim().max(200, 'Keep the title under 200 characters'),
    instructions: z.string().trim().max(2_000).nullable().optional(),
    classId: id('cls').nullable().optional(),
    subjectId: id('sub').nullable().optional(),
    chapterId: id('chp').nullable().optional(),
    topicIds: z.array(id('top')).max(30).default([]),
    status: z.enum(['draft', 'ready']),
    settings: quizSettingsSchema,
    questions: z.array(questionSchema).max(200, 'At most 200 questions'),
  })
  .superRefine((v, ctx) => {
    if (v.status === 'draft') return;
    if (!v.title.trim()) ctx.addIssue({ code: 'custom', path: ['title'], message: 'Give the quiz a title' });
    if (v.questions.length === 0) {
      ctx.addIssue({ code: 'custom', path: ['questions'], message: 'Add at least one question' });
    }
    v.questions.forEach((q, i) => {
      const problem = questionProblem(q);
      if (problem) ctx.addIssue({ code: 'custom', path: ['questions', i], message: problem });
    });
  });
export type SaveQuizInput = z.input<typeof saveQuizSchema>;

export const attemptIdSchema = z.object({ attemptId: id('qat') });
export const quizItemSchema = z.object({ itemId: id('cnt') });

export const saveAnswerSchema = z.object({
  attemptId: id('qat'),
  questionId: id('qq'),
  /** Original option indexes (the client maps its shuffled display back). */
  selected: z.array(z.number().int().min(0).max(9)).max(10).optional(),
  text: z.string().max(20_000, 'Your answer is too long (20,000 characters max)').optional(),
});
export type SaveAnswerInput = z.input<typeof saveAnswerSchema>;

export const advanceSchema = z.object({ attemptId: id('qat'), fromIndex: z.number().int().min(0).max(500) });

export const gradeAnswerSchema = z.object({
  attemptId: id('qat'),
  questionId: id('qq'),
  earned: z.number().min(0, 'Marks can’t be negative').max(100),
  feedback: z.string().trim().max(2_000).nullable().optional(),
});
export type GradeAnswerInput = z.input<typeof gradeAnswerSchema>;
