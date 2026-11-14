import { describe, expect, it } from 'vitest';
import { gradeAnswer, isAnswered, normalizeText, parseNumber, scoreAttempt, type GradableQuestion } from './grading';
import { attemptOrder, seededShuffle } from './shuffle';
import {
  attemptDeadline,
  formatClock,
  isPastDeadline,
  questionLimits,
  resolvePosition,
  secondsLeft,
  timeLabel,
  totalTimeSec,
} from './timer';
import { quizTopicIds } from './topics';

describe('quiz topics', () => {
  it('uses the item topics, else the distinct question topics in order', () => {
    expect(quizTopicIds(['t2', 't1', 't2'], [{ topicId: 't9' }])).toEqual(['t2', 't1']);
    expect(quizTopicIds([], [{ topicId: 't3' }, { topicId: null }, { topicId: 't1' }, { topicId: 't3' }])).toEqual([
      't3',
      't1',
    ]);
    expect(quizTopicIds([], [])).toEqual([]);
  });
});

const q = (over: Partial<GradableQuestion> & Pick<GradableQuestion, 'kind'>): GradableQuestion => ({
  id: 'q1',
  options: [],
  correctIndexes: [],
  acceptedAnswers: [],
  numericAnswer: null,
  tolerance: 0,
  marks: 2,
  difficulty: 'medium',
  ...over,
});

describe('grading every question type', () => {
  it('single choice', () => {
    const single = q({ kind: 'single', options: ['a', 'b', 'c'], correctIndexes: [1] });
    expect(gradeAnswer(single, { questionId: 'q1', selected: [1] })).toMatchObject({ correct: true, earned: 2 });
    expect(gradeAnswer(single, { questionId: 'q1', selected: [0] })).toMatchObject({ correct: false, earned: 0 });
    expect(gradeAnswer(single, { questionId: 'q1', selected: [1, 0] }).correct).toBe(false);
    expect(gradeAnswer(single, undefined)).toMatchObject({ correct: false, earned: 0 });
  });

  it('multiple choice needs exactly the correct set', () => {
    const multi = q({ kind: 'multi', options: ['a', 'b', 'c', 'd'], correctIndexes: [0, 2] });
    expect(gradeAnswer(multi, { questionId: 'q1', selected: [2, 0] }).correct).toBe(true);
    expect(gradeAnswer(multi, { questionId: 'q1', selected: [0] }).correct).toBe(false);
    expect(gradeAnswer(multi, { questionId: 'q1', selected: [0, 1, 2] }).correct).toBe(false);
  });

  it('true / false', () => {
    const tf = q({ kind: 'true_false', options: ['True', 'False'], correctIndexes: [1] });
    expect(gradeAnswer(tf, { questionId: 'q1', selected: [1] }).correct).toBe(true);
    expect(gradeAnswer(tf, { questionId: 'q1', selected: [0] }).correct).toBe(false);
  });

  it('short answer ignores case, spaces and trailing punctuation', () => {
    const short = q({ kind: 'short', acceptedAnswers: ['Visited set', 'seen set'] });
    expect(gradeAnswer(short, { questionId: 'q1', text: '  visited   SET. ' }).correct).toBe(true);
    expect(gradeAnswer(short, { questionId: 'q1', text: 'Seen set' }).correct).toBe(true);
    expect(gradeAnswer(short, { questionId: 'q1', text: 'queue' }).correct).toBe(false);
    expect(gradeAnswer(short, { questionId: 'q1', text: '' }).correct).toBe(false);
    expect(normalizeText('  Hello   World!! ')).toBe('hello world');
  });

  it('numeric with tolerance', () => {
    const num = q({ kind: 'numeric', numericAnswer: 9.8, tolerance: 0.1 });
    expect(gradeAnswer(num, { questionId: 'q1', text: '9.75' }).correct).toBe(true);
    expect(gradeAnswer(num, { questionId: 'q1', text: '9.9' }).correct).toBe(true);
    expect(gradeAnswer(num, { questionId: 'q1', text: '10' }).correct).toBe(false);
    expect(gradeAnswer(num, { questionId: 'q1', text: 'ten' }).correct).toBe(false);
    const exact = q({ kind: 'numeric', numericAnswer: 1000, tolerance: 0 });
    expect(gradeAnswer(exact, { questionId: 'q1', text: '1,000' }).correct).toBe(true);
    expect(parseNumber('1e3')).toBe(1000);
    expect(parseNumber('1.2.3')).toBeNull();
  });

  it('long answers wait for the teacher; empty ones score 0', () => {
    const long = q({ kind: 'long', marks: 5 });
    expect(gradeAnswer(long, { questionId: 'q1', text: 'My essay' })).toMatchObject({ pending: true, earned: 0 });
    expect(gradeAnswer(long, { questionId: 'q1', text: '  ' })).toMatchObject({ correct: false, earned: 0 });
    expect(gradeAnswer(long, { questionId: 'q1', text: '  ' }).pending).toBeUndefined();
  });

  it('scores an attempt with pending, manual marks and difficulty', () => {
    const questions: GradableQuestion[] = [
      q({ id: 'a', kind: 'single', options: ['x', 'y'], correctIndexes: [0], marks: 1, difficulty: 'easy' }),
      q({ id: 'b', kind: 'short', acceptedAnswers: ['bfs'], marks: 2, difficulty: 'hard' }),
      q({ id: 'c', kind: 'long', marks: 5, difficulty: 'medium' }),
    ];
    const first = scoreAttempt(questions, [
      { questionId: 'a', selected: [0] },
      { questionId: 'b', text: 'dfs' },
      { questionId: 'c', text: 'An answer' },
    ]);
    expect(first).toMatchObject({ score: 1, maxScore: 8, correctCount: 1, questionCount: 3, needsGrading: true });
    expect(first.byDifficulty).toEqual({ easy: { right: 1, total: 1 }, hard: { right: 0, total: 1 } });
    const graded = first.answers.map((x) => (x.questionId === 'c' ? { ...x, earned: 4, pending: false } : x));
    const second = scoreAttempt(questions, graded);
    expect(second).toMatchObject({ score: 5, needsGrading: false, correctCount: 2 });
    expect(second.byDifficulty.medium).toEqual({ right: 1, total: 1 });
  });

  it('knows what counts as answered', () => {
    expect(isAnswered('single', { questionId: 'x', selected: [] })).toBe(false);
    expect(isAnswered('short', { questionId: 'x', text: ' a ' })).toBe(true);
    expect(isAnswered('long', undefined)).toBe(false);
  });
});

describe('timers', () => {
  const start = new Date('2026-11-14T10:00:00Z');
  const qs = [{ timeLimitSec: null }, { timeLimitSec: 30 }, { timeLimitSec: null }];

  it('computes deadlines per mode, capped by the close date', () => {
    const quiz = { timerMode: 'quiz' as const, quizMinutes: 10, perQuestionSec: 45 };
    expect(attemptDeadline(quiz, qs, start, null)).toEqual(new Date('2026-11-14T10:10:00Z'));
    expect(attemptDeadline(quiz, qs, start, new Date('2026-11-14T10:05:00Z'))).toEqual(
      new Date('2026-11-14T10:05:00Z'),
    );
    const perQ = { timerMode: 'question' as const, quizMinutes: 10, perQuestionSec: 45 };
    expect(questionLimits(perQ, qs)).toEqual([45, 30, 45]);
    expect(totalTimeSec(perQ, qs)).toBe(120);
    const both = { timerMode: 'both' as const, quizMinutes: 1, perQuestionSec: 45 };
    expect(totalTimeSec(both, qs)).toBe(60);
    const none = { timerMode: 'none' as const, quizMinutes: 10, perQuestionSec: 45 };
    expect(attemptDeadline(none, qs, start, null)).toBeNull();
    expect(timeLabel(none, qs)).toBe('No time limit');
    expect(timeLabel(quiz, qs)).toBe('10 min');
  });

  it('applies a grace period to late answers', () => {
    const deadline = new Date('2026-11-14T10:10:00Z');
    expect(isPastDeadline(deadline, new Date('2026-11-14T10:10:04Z'))).toBe(false);
    expect(isPastDeadline(deadline, new Date('2026-11-14T10:10:06Z'))).toBe(true);
    expect(isPastDeadline(null, new Date('2030-01-01'))).toBe(false);
    expect(secondsLeft(deadline, new Date('2026-11-14T10:09:00.500Z'))).toBe(60);
    expect(secondsLeft(deadline, new Date('2026-11-14T11:00:00Z'))).toBe(0);
  });

  it('resolves the per-question position after a refresh', () => {
    const limits = [45, 30, 45];
    expect(resolvePosition(limits, 0, start, new Date('2026-11-14T10:00:20Z'))).toMatchObject({ index: 0, finished: false });
    const p = resolvePosition(limits, 0, start, new Date('2026-11-14T10:01:00Z'));
    expect(p).toMatchObject({ index: 1, finished: false });
    expect(p.endsAt).toEqual(new Date('2026-11-14T10:01:15Z'));
    expect(resolvePosition(limits, 0, start, new Date('2026-11-14T10:03:00Z')).finished).toBe(true);
  });

  it('formats clocks', () => {
    expect(formatClock(65)).toBe('1:05');
    expect(formatClock(3725)).toBe('1:02:05');
    expect(formatClock(-3)).toBe('0:00');
  });
});

describe('shuffle', () => {
  const questions = Array.from({ length: 8 }, (_, i) => ({ id: `q${i}`, kind: 'single', optionCount: 4 }));

  it('is deterministic per attempt and differs between attempts', () => {
    const a = attemptOrder(questions, { shuffleQuestions: true, shuffleOptions: true, seed: 'qat_1' });
    const again = attemptOrder(questions, { shuffleQuestions: true, shuffleOptions: true, seed: 'qat_1' });
    const other = attemptOrder(questions, { shuffleQuestions: true, shuffleOptions: true, seed: 'qat_2' });
    expect(again).toEqual(a);
    expect(other.questionOrder).not.toEqual(a.questionOrder);
    expect([...a.questionOrder].sort()).toEqual(questions.map((x) => x.id).sort());
    for (const order of Object.values(a.optionOrders)) expect([...order].sort()).toEqual([0, 1, 2, 3]);
  });

  it('keeps order when shuffling is off and never shuffles true/false', () => {
    const plain = attemptOrder(questions, { shuffleQuestions: false, shuffleOptions: false, seed: 'x' });
    expect(plain.questionOrder).toEqual(questions.map((x) => x.id));
    const tf = attemptOrder([{ id: 't', kind: 'true_false', optionCount: 2 }], {
      shuffleQuestions: true,
      shuffleOptions: true,
      seed: 'y',
    });
    expect(tf.optionOrders.t).toEqual([0, 1]);
    expect(seededShuffle([1, 2, 3], 's')).toEqual(seededShuffle([1, 2, 3], 's'));
  });
});
