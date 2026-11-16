import 'server-only';
import { and, asc, desc, eq, inArray, isNull, ne } from 'drizzle-orm';
import { contentItems, contentShares, grades, quizAttempts, quizzes, topics, type QuizAnswer } from '@/db/schema';
import type { StudentContext } from '@/lib/context';
import { requireStudentFeature } from '@/lib/context';
import { getDb, withTransaction, type Db, type Tx } from '@/lib/db';
import { conflict, notFound, validation } from '@/lib/errors';
import { newId } from '@/lib/ids';
import { studentFeaturesFor } from '@/lib/features';
import { enqueue } from '@/lib/jobs';
import { logger } from '@/lib/logger';
import { track } from '@/lib/usage';
import { levelOf, mixOf, overallLevel, type ScoresByDifficulty } from '@/features/difficulty';
import { loadStudentItems, type StudentItem } from '@/features/content_library';
import { isAnswered, percentOf, scoreAttempt, type GradableQuestion } from '../lib/grading';
import { attemptOrder } from '../lib/shuffle';
import { quizTopicIds } from '../lib/topics';
import {
  attemptDeadline,
  GRACE_MS,
  hasQuestionTimer,
  isPastDeadline,
  questionLimits,
  resolvePosition,
  timeLabel,
  type TimerMode,
} from '../lib/timer';
import type { SaveAnswerInput } from '../schemas';
import { loadQuiz, type QuizQuestionRow, type QuizRow } from './builder';

export type QuizAttemptRow = typeof quizAttempts.$inferSelect;

export function gradable(q: QuizQuestionRow): GradableQuestion {
  return {
    id: q.id,
    kind: q.kind,
    options: q.options,
    correctIndexes: q.correctIndexes,
    acceptedAnswers: q.acceptedAnswers,
    numericAnswer: q.numericAnswer,
    tolerance: q.tolerance,
    marks: q.marks,
    difficulty: q.difficulty,
  };
}

/** When the quiz stops taking answers for this student: the teacher closed it, or the share's close date. */
export function closesAt(quiz: Pick<QuizRow, 'closedAt'>, share: { dueAt: Date | null } | null): Date | null {
  const dates = [quiz.closedAt, share?.dueAt ?? null].filter((d): d is Date => d instanceof Date);
  if (!dates.length) return null;
  return dates.reduce((a, b) => (a < b ? a : b));
}

/**
 * Whether a student may see their score and the answers now. For `after_due`, pass `revealAt(quiz)` — the time the
 * quiz is closed for **everyone** — never one student's own close date (another batch may still be taking it).
 */
export function resultsVisible(showResults: QuizRow['showResults'], reveal: Date | null, now: Date): boolean {
  if (showResults === 'immediately') return true;
  if (showResults === 'never') return false;
  return reveal !== null && reveal <= now;
}

/**
 * When an `after_due` quiz may reveal results: the teacher closed it, or every active share has a close date and the
 * last one passed. Null while some share is still open-ended (or nothing is shared).
 */
export async function revealAt(quiz: Pick<QuizRow, 'closedAt' | 'contentItemId'>, db: Db = getDb()): Promise<Date | null> {
  if (quiz.closedAt) return quiz.closedAt;
  const rows = await db
    .select({ dueAt: contentShares.dueAt })
    .from(contentShares)
    .where(and(eq(contentShares.contentItemId, quiz.contentItemId), isNull(contentShares.revokedAt)));
  if (!rows.length || rows.some((r) => !r.dueAt)) return null;
  return rows.reduce<Date>((a, r) => (r.dueAt && r.dueAt > a ? r.dueAt : a), new Date(0));
}

async function visibleNow(quiz: QuizRow, now: Date, db: Db = getDb()): Promise<boolean> {
  if (quiz.showResults !== 'after_due') return resultsVisible(quiz.showResults, null, now);
  return resultsVisible(quiz.showResults, await revealAt(quiz, db), now);
}

/**
 * Quiz content items (ids) whose results students may see now — for gradebook reads ("My marks", the student home):
 * a quiz grade stays hidden while the quiz hides results.
 */
export async function quizItemsWithVisibleResults(itemIds: readonly string[], db: Db = getDb()): Promise<Set<string>> {
  const ids = [...new Set(itemIds)];
  if (!ids.length) return new Set();
  const rows = await db.select().from(quizzes).where(inArray(quizzes.contentItemId, ids));
  const now = new Date();
  const out = new Set<string>();
  for (const q of rows) if (await visibleNow(q, now, db)) out.add(q.contentItemId);
  // Items without a quiz row (e.g. practice sets graded elsewhere) have nothing to hide.
  for (const id of ids) if (!rows.some((q) => q.contentItemId === id)) out.add(id);
  return out;
}

interface Access {
  shared: StudentItem;
  quiz: QuizRow;
  questions: QuizQuestionRow[];
}

async function loadAccess(ctx: StudentContext, itemId: string, db: Db = getDb()): Promise<Access> {
  const [shared] = await loadStudentItems(ctx, { itemId, kind: 'quiz' }, db);
  if (!shared) throw notFound('Quiz');
  const { quiz, questions } = await loadQuiz(shared.item.orgId, shared.item.id, db);
  return { shared, quiz, questions };
}

function orderedQuestions(questions: QuizQuestionRow[], order: readonly string[]): QuizQuestionRow[] {
  const byId = new Map(questions.map((q) => [q.id, q]));
  const out = order.flatMap((id) => (byId.has(id) ? [byId.get(id) as QuizQuestionRow] : []));
  // Questions added after the attempt started go last (not shown, but keep scoring stable).
  return out;
}

// ---------------------------------------------------------------- finalize (submit / auto-submit)

/**
 * Scores and closes an in-progress attempt. Idempotent: a finished attempt is returned unchanged. Long answers make
 * the attempt wait for manual marks; otherwise the student's best quiz score goes to the gradebook.
 */
export async function finalizeAttempt(
  attemptId: string,
  options: { auto: boolean; now?: Date },
  db: Db = getDb(),
): Promise<QuizAttemptRow> {
  const now = options.now ?? new Date();
  const row = await withTransaction(async (tx) => {
    const [attempt] = await tx
      .select()
      .from(quizAttempts)
      .where(eq(quizAttempts.id, attemptId))
      .for('update');
    if (!attempt) throw notFound('Attempt');
    if (attempt.status !== 'in_progress') return attempt;
    const [item] = await tx
      .select({
        id: contentItems.id,
        title: contentItems.title,
        ownerId: contentItems.ownerId,
        classId: contentItems.classId,
        topicIds: contentItems.topicIds,
      })
      .from(contentItems)
      .where(eq(contentItems.id, attempt.contentItemId));
    const { quiz, questions } = await loadQuiz(attempt.orgId, attempt.contentItemId, tx);
    const scored = scoreAttempt(
      orderedQuestions(questions, attempt.questionOrder).map(gradable),
      attempt.answers,
    );
    const end = attempt.deadlineAt && attempt.deadlineAt < now ? attempt.deadlineAt : now;
    const pctScore = percentOf(scored.score, scored.maxScore);
    const [updated] = await tx
      .update(quizAttempts)
      .set({
        status: options.auto ? 'auto_submitted' : 'submitted',
        submittedAt: now,
        usedSec: Math.max(0, Math.round((end.getTime() - attempt.startedAt.getTime()) / 1000)),
        answers: scored.answers,
        score: scored.score,
        maxScore: scored.maxScore,
        correctCount: scored.correctCount,
        questionCount: scored.questionCount,
        byDifficulty: scored.byDifficulty,
        needsGrading: scored.needsGrading,
        passed:
          scored.needsGrading || quiz.passMarkPct === null || pctScore === null
            ? null
            : pctScore >= quiz.passMarkPct,
      })
      .where(eq(quizAttempts.id, attempt.id))
      .returning();
    if (!updated) throw new Error('update failed');
    if (!scored.needsGrading && item) await syncGrade(tx, updated, item);
    return updated;
  }, db);
  // Manual submits are tracked with the student's context in submitAttempt; time-outs and closes are tracked here.
  if (options.auto && row.submittedAt?.getTime() === now.getTime()) {
    const [owner] = await db
      .select({ ownerId: contentItems.ownerId })
      .from(contentItems)
      .where(eq(contentItems.id, row.contentItemId))
      .limit(1);
    await track(
      { kind: 'system' },
      'quizzes.attempt_submitted',
      { auto: true },
      { orgId: row.orgId, teacherId: owner?.ownerId ?? null },
    );
  }
  return row;
}

/** Writes the student's best finished attempt for this quiz to the gradebook (one row per quiz per student). */
export async function syncGrade(
  tx: Tx,
  attempt: QuizAttemptRow,
  item: { id: string; title: string; ownerId: string; classId: string | null; topicIds: string[] },
): Promise<void> {
  const finished = await tx
    .select({
      id: quizAttempts.id,
      score: quizAttempts.score,
      maxScore: quizAttempts.maxScore,
      submittedAt: quizAttempts.submittedAt,
    })
    .from(quizAttempts)
    .where(
      and(
        eq(quizAttempts.orgId, attempt.orgId),
        eq(quizAttempts.quizId, attempt.quizId),
        eq(quizAttempts.studentId, attempt.studentId),
        ne(quizAttempts.status, 'in_progress'),
        eq(quizAttempts.needsGrading, false),
      ),
    );
  const best = finished
    .filter((a) => a.score !== null && a.maxScore !== null)
    .sort((a, b) => (percentOf(b.score, b.maxScore) ?? 0) - (percentOf(a.score, a.maxScore) ?? 0))[0];
  if (!best || best.score === null || best.maxScore === null) return;
  const values = {
    orgId: attempt.orgId,
    studentId: attempt.studentId,
    teacherId: item.ownerId,
    source: 'quiz' as const,
    sourceId: item.id,
    title: item.title,
    classId: item.classId,
    topicIds: item.topicIds,
    score: best.score,
    maxScore: best.maxScore,
    gradedAt: best.submittedAt ?? new Date(),
  };
  await tx
    .insert(grades)
    .values(values)
    .onConflictDoUpdate({
      target: [grades.source, grades.sourceId, grades.studentId],
      set: { score: values.score, maxScore: values.maxScore, gradedAt: values.gradedAt, title: values.title },
    });
}

/** Finalizes an in-progress attempt whose time ran out (lazy check on every read, plus the auto-submit job). */
async function expireIfDue(attempt: QuizAttemptRow, questions: QuizQuestionRow[], quiz: QuizRow, now: Date) {
  if (attempt.status !== 'in_progress') return attempt;
  if (isPastDeadline(attempt.deadlineAt, now)) return finalizeAttempt(attempt.id, { auto: true, now });
  if (hasQuestionTimer(quiz.timerMode) && attempt.currentStartedAt) {
    const limits = questionLimits(quiz, orderedQuestions(questions, attempt.questionOrder));
    const pos = resolvePosition(
      limits,
      attempt.currentIndex,
      attempt.currentStartedAt,
      new Date(now.getTime() - GRACE_MS),
    );
    if (pos.finished) return finalizeAttempt(attempt.id, { auto: true, now });
  }
  return attempt;
}

// ---------------------------------------------------------------- start

export async function startAttempt(
  ctx: StudentContext,
  itemId: string,
): Promise<{ attemptId: string; resumed: boolean }> {
  const db = getDb();
  const now = new Date();
  const { shared, quiz, questions } = await loadAccess(ctx, itemId, db);
  if (questions.length === 0) throw conflict('This quiz has no questions yet.');
  const closes = closesAt(quiz, shared.share);
  if (closes && closes <= now) throw conflict('This quiz is closed.');

  const mine = await db
    .select()
    .from(quizAttempts)
    .where(and(eq(quizAttempts.quizId, quiz.id), eq(quizAttempts.studentId, shared.studentId)))
    .orderBy(desc(quizAttempts.attemptNo));
  const open = mine.find((a) => a.status === 'in_progress');
  if (open) {
    const after = await expireIfDue(open, questions, quiz, now);
    if (after.status === 'in_progress') return { attemptId: open.id, resumed: true };
  }
  const finished = (
    await db
      .select({ id: quizAttempts.id })
      .from(quizAttempts)
      .where(and(eq(quizAttempts.quizId, quiz.id), eq(quizAttempts.studentId, shared.studentId)))
  ).length;
  if (quiz.attemptsAllowed > 0 && finished >= quiz.attemptsAllowed) {
    throw conflict(
      quiz.attemptsAllowed === 1 ? 'You have already taken this quiz.' : 'You have used all your attempts.',
    );
  }

  const attemptId = newId('qat');
  const { questionOrder, optionOrders } = attemptOrder(
    questions.map((q) => ({ id: q.id, kind: q.kind, optionCount: q.options.length })),
    { shuffleQuestions: quiz.shuffleQuestions, shuffleOptions: quiz.shuffleOptions, seed: attemptId },
  );
  const deadlineAt = attemptDeadline(quiz, orderedQuestions(questions, questionOrder), now, closes);
  try {
    await db.insert(quizAttempts).values({
      id: attemptId,
      orgId: shared.item.orgId,
      quizId: quiz.id,
      contentItemId: shared.item.id,
      shareId: shared.share.id,
      studentId: shared.studentId,
      attemptNo: (mine[0]?.attemptNo ?? 0) + 1,
      status: 'in_progress',
      startedAt: now,
      deadlineAt,
      questionOrder,
      optionOrders,
      currentIndex: 0,
      currentStartedAt: now,
      answers: [],
    });
  } catch (error) {
    logger.info({ err: error, itemId }, 'quizzes: concurrent start');
    throw conflict('This quiz was just started in another tab. Refresh the page.');
  }
  if (deadlineAt) {
    await enqueue(
      'quizzes.auto_submit',
      { attemptId },
      {
        runAt: new Date(deadlineAt.getTime() + GRACE_MS + 1_000),
        dedupeKey: `quizzes.auto_submit:${attemptId}`,
        orgId: shared.item.orgId,
        teacherId: shared.item.ownerId,
      },
    );
  }
  await track(
    ctx,
    'quizzes.attempt_started',
    {},
    { orgId: shared.item.orgId, teacherId: shared.item.ownerId },
  );
  return { attemptId, resumed: false };
}

// ---------------------------------------------------------------- own attempt

async function loadOwnAttempt(ctx: StudentContext, attemptId: string, db: Db = getDb()) {
  const [attempt] = await db
    .select()
    .from(quizAttempts)
    .where(and(eq(quizAttempts.id, attemptId), inArray(quizAttempts.studentId, ctx.studentIds)))
    .limit(1);
  if (!attempt) throw notFound('Attempt');
  const [item] = await db
    .select()
    .from(contentItems)
    .where(eq(contentItems.id, attempt.contentItemId))
    .limit(1);
  if (!item || item.status === 'archived') throw notFound('Quiz');
  await requireStudentFeature(ctx, 'quizzes', { teacherId: item.ownerId, orgId: item.orgId });
  const { quiz, questions } = await loadQuiz(item.orgId, item.id, db);
  return { attempt, item, quiz, questions };
}

export interface TakingQuestion {
  id: string;
  kind: QuizQuestionRow['kind'];
  prompt: string;
  /** Options in this attempt's display order; `index` is the original index to send back. */
  options: { index: number; label: string }[];
  marks: number;
  difficulty: 'easy' | 'medium' | 'hard' | null;
  hint: string | null;
  section: string | null;
  timeLimitSec: number;
  /**
   * Per-question timers: a question the student hasn't reached yet is sent without its prompt, options and hint
   * (`advanceQuestion` returns it when its turn comes), so the whole quiz can't be read ahead.
   */
  hidden?: boolean;
}

function takingQuestion(
  q: QuizQuestionRow,
  attempt: Pick<QuizAttemptRow, 'optionOrders'>,
  timeLimitSec: number,
  showDifficulty: boolean,
  hidden = false,
): TakingQuestion {
  return {
    id: q.id,
    kind: q.kind,
    prompt: hidden ? '' : q.prompt,
    options: hidden
      ? []
      : (attempt.optionOrders[q.id] ?? q.options.map((_, k) => k)).flatMap((index) =>
          q.options[index] === undefined ? [] : [{ index, label: q.options[index] }],
        ),
    marks: q.marks,
    difficulty: showDifficulty ? levelOf(q.difficulty) : null,
    hint: hidden ? null : q.hint,
    section: q.section,
    timeLimitSec,
    ...(hidden ? { hidden: true } : {}),
  };
}

export interface AttemptView {
  attemptId: string;
  itemId: string;
  title: string;
  instructions: string | null;
  status: QuizAttemptRow['status'];
  timerMode: TimerMode;
  serverNow: string;
  startedAt: string;
  deadlineAt: string | null;
  /** Per-question timers: the question on screen and when its time ends. */
  position: { index: number; endsAt: string | null } | null;
  questions: TakingQuestion[];
  answers: { questionId: string; selected?: number[]; text?: string }[];
  showDifficulty: boolean;
}

/** The attempt for the taking screen (no answer key). Expired attempts are finalized first. */
export async function getAttemptView(ctx: StudentContext, attemptId: string): Promise<AttemptView> {
  const now = new Date();
  const loaded = await loadOwnAttempt(ctx, attemptId);
  const { item, quiz, questions } = loaded;
  let attempt = await expireIfDue(loaded.attempt, questions, quiz, now);
  const ordered = orderedQuestions(questions, attempt.questionOrder);
  const limits = questionLimits(quiz, ordered);
  let position: AttemptView['position'] = null;
  if (attempt.status === 'in_progress' && hasQuestionTimer(quiz.timerMode) && attempt.currentStartedAt) {
    const pos = resolvePosition(limits, attempt.currentIndex, attempt.currentStartedAt, now);
    if (pos.index !== attempt.currentIndex) {
      const [moved] = await getDb()
        .update(quizAttempts)
        .set({ currentIndex: pos.index, currentStartedAt: pos.startedAt })
        .where(and(eq(quizAttempts.id, attempt.id), eq(quizAttempts.status, 'in_progress')))
        .returning();
      if (moved) attempt = moved;
    }
    position = { index: pos.index, endsAt: pos.endsAt?.toISOString() ?? null };
  }
  const showDifficulty = (
    await studentFeaturesFor({ teacherId: item.ownerId, orgId: item.orgId })
  ).features.has('difficulty');
  return {
    attemptId: attempt.id,
    itemId: item.id,
    title: item.title,
    instructions: quiz.instructions,
    status: attempt.status,
    timerMode: quiz.timerMode,
    serverNow: now.toISOString(),
    startedAt: attempt.startedAt.toISOString(),
    deadlineAt: attempt.deadlineAt?.toISOString() ?? null,
    position,
    questions: ordered.map((q, i) =>
      takingQuestion(
        q,
        attempt,
        limits[i] ?? quiz.perQuestionSec,
        showDifficulty,
        position !== null && i > position.index,
      ),
    ),
    answers: attempt.answers.map((a) => ({ questionId: a.questionId, selected: a.selected, text: a.text })),
    showDifficulty,
  };
}

// ---------------------------------------------------------------- answer / advance / submit

const TIME_UP = "Time's up. Your answers were submitted.";

export async function saveAnswer(ctx: StudentContext, input: SaveAnswerInput): Promise<{ savedAt: string }> {
  const now = new Date();
  const { attempt, quiz, questions } = await loadOwnAttempt(ctx, input.attemptId);
  if (attempt.status !== 'in_progress') throw conflict('This attempt is already submitted.');
  if (isPastDeadline(attempt.deadlineAt, now)) {
    await finalizeAttempt(attempt.id, { auto: true, now });
    throw conflict(TIME_UP);
  }
  const question = questions.find((q) => q.id === input.questionId);
  const displayIndex = attempt.questionOrder.indexOf(input.questionId);
  if (!question || displayIndex < 0) throw notFound('Question');

  if (hasQuestionTimer(quiz.timerMode) && attempt.currentStartedAt) {
    const limits = questionLimits(quiz, orderedQuestions(questions, attempt.questionOrder));
    // The grace period lets an answer typed in the last second still count.
    const pos = resolvePosition(
      limits,
      attempt.currentIndex,
      attempt.currentStartedAt,
      new Date(now.getTime() - GRACE_MS),
    );
    if (pos.finished) {
      await finalizeAttempt(attempt.id, { auto: true, now });
      throw conflict(TIME_UP);
    }
    if (displayIndex !== pos.index) throw conflict("Time's up for this question. Your answer is locked.");
  }

  const answer: QuizAnswer = { questionId: question.id };
  if (question.kind === 'short' || question.kind === 'numeric' || question.kind === 'long') {
    answer.text = (input.text ?? '').slice(0, 20_000);
  } else {
    const selected = [...new Set(input.selected ?? [])];
    if (selected.some((i) => i >= question.options.length))
      throw validation({ selected: ['Pick one of the options'] });
    if ((question.kind === 'single' || question.kind === 'true_false') && selected.length > 1) {
      throw validation({ selected: ['Pick only one answer'] });
    }
    answer.selected = selected.sort((a, b) => a - b);
  }
  answer.usedSec = Math.round((now.getTime() - attempt.startedAt.getTime()) / 1000);

  await withTransaction(async (tx) => {
    const [locked] = await tx
      .select()
      .from(quizAttempts)
      .where(eq(quizAttempts.id, attempt.id))
      .for('update');
    if (!locked || locked.status !== 'in_progress') throw conflict('This attempt is already submitted.');
    const answers = locked.answers.filter((a) => a.questionId !== answer.questionId);
    answers.push(answer);
    await tx.update(quizAttempts).set({ answers }).where(eq(quizAttempts.id, attempt.id));
  });
  return { savedAt: now.toISOString() };
}

/** Per-question timers: moves on from `fromIndex` (no going back). Submits after the last question. */
export async function advanceQuestion(
  ctx: StudentContext,
  input: { attemptId: string; fromIndex: number },
): Promise<{ index: number; endsAt: string | null; finished: boolean; question?: TakingQuestion }> {
  const now = new Date();
  const { attempt, quiz, questions, item } = await loadOwnAttempt(ctx, input.attemptId);
  if (attempt.status !== 'in_progress')
    return { index: attempt.questionOrder.length, endsAt: null, finished: true };
  if (!hasQuestionTimer(quiz.timerMode) || !attempt.currentStartedAt) {
    throw conflict('This quiz lets you move between questions freely.');
  }
  const ordered = orderedQuestions(questions, attempt.questionOrder);
  const limits = questionLimits(quiz, ordered);
  let pos = resolvePosition(limits, attempt.currentIndex, attempt.currentStartedAt, now);
  if (!pos.finished && pos.index === input.fromIndex) {
    const next = input.fromIndex + 1;
    pos = {
      index: next,
      startedAt: now,
      endsAt: next < limits.length ? new Date(now.getTime() + (limits[next] ?? 0) * 1000) : null,
      finished: next >= limits.length,
    };
  }
  if (pos.finished || isPastDeadline(attempt.deadlineAt, now)) {
    await finalizeAttempt(attempt.id, { auto: false, now });
    return { index: limits.length, endsAt: null, finished: true };
  }
  await getDb()
    .update(quizAttempts)
    .set({ currentIndex: pos.index, currentStartedAt: pos.startedAt })
    .where(and(eq(quizAttempts.id, attempt.id), eq(quizAttempts.status, 'in_progress')));
  const current = ordered[pos.index];
  const showDifficulty = (
    await studentFeaturesFor({ teacherId: item.ownerId, orgId: item.orgId })
  ).features.has('difficulty');
  return {
    index: pos.index,
    endsAt: pos.endsAt?.toISOString() ?? null,
    finished: false,
    ...(current
      ? { question: takingQuestion(current, attempt, limits[pos.index] ?? quiz.perQuestionSec, showDifficulty) }
      : {}),
  };
}

/**
 * Submits the attempt. After the deadline (plus grace) a submit is refused as late: the attempt is closed as
 * auto-submitted with only the answers saved in time, and CONFLICT is returned.
 */
export async function submitAttempt(
  ctx: StudentContext,
  attemptId: string,
): Promise<{ attemptId: string; itemId: string }> {
  const now = new Date();
  const { attempt, item } = await loadOwnAttempt(ctx, attemptId);
  if (attempt.status !== 'in_progress') return { attemptId, itemId: item.id };
  if (isPastDeadline(attempt.deadlineAt, now)) {
    await finalizeAttempt(attempt.id, { auto: true, now });
    throw conflict(TIME_UP);
  }
  await finalizeAttempt(attempt.id, { auto: false, now });
  await track(ctx, 'quizzes.attempt_submitted', {}, { orgId: item.orgId, teacherId: item.ownerId });
  return { attemptId, itemId: item.id };
}

// ---------------------------------------------------------------- results (student)

export interface ReviewItem {
  id: string;
  kind: QuizQuestionRow['kind'];
  prompt: string;
  options: string[];
  correctIndexes: number[];
  acceptedAnswers: string[];
  numericAnswer: number | null;
  tolerance: number;
  explanation: string | null;
  marks: number;
  difficulty: 'easy' | 'medium' | 'hard' | null;
  answer: { selected?: number[]; text?: string } | null;
  answered: boolean;
  correct: boolean;
  earned: number;
  pending: boolean;
  feedback: string | null;
  timedOut: boolean;
}

export interface AttemptResult {
  attemptId: string;
  itemId: string;
  title: string;
  status: QuizAttemptRow['status'];
  submittedAt: string | null;
  usedSec: number | null;
  visible: boolean;
  /** Why results are hidden (when not visible). */
  hiddenReason: string | null;
  score: number | null;
  maxScore: number | null;
  percent: number | null;
  correctCount: number | null;
  questionCount: number | null;
  needsGrading: boolean;
  passMarkPct: number | null;
  passed: boolean | null;
  byDifficulty: ScoresByDifficulty | null;
  attemptsUsed: number;
  attemptsAllowed: number;
  canRetry: boolean;
  review: ReviewItem[];
}

export async function getAttemptResult(ctx: StudentContext, attemptId: string): Promise<AttemptResult> {
  const now = new Date();
  const loaded = await loadOwnAttempt(ctx, attemptId);
  const { item, quiz, questions } = loaded;
  const attempt = await expireIfDue(loaded.attempt, questions, quiz, now);
  if (attempt.status === 'in_progress') throw conflict('Finish the quiz first.');
  const features = (await studentFeaturesFor({ teacherId: item.ownerId, orgId: item.orgId })).features;
  const showDifficulty = features.has('difficulty');
  const [shared] = await loadStudentItems(ctx, { itemId: item.id, kind: 'quiz' });
  const closes = closesAt(quiz, shared?.share ?? null);
  const visible = await visibleNow(quiz, now);
  const all = await getDb()
    .select({ id: quizAttempts.id })
    .from(quizAttempts)
    .where(and(eq(quizAttempts.quizId, quiz.id), eq(quizAttempts.studentId, attempt.studentId)));
  const open = !closes || closes > now;
  const canRetry = !!shared && open && (quiz.attemptsAllowed === 0 || all.length < quiz.attemptsAllowed);
  const answers = new Map(attempt.answers.map((a) => [a.questionId, a]));
  const review: ReviewItem[] = visible
    ? orderedQuestions(questions, attempt.questionOrder).map((q) => {
        const a = answers.get(q.id);
        return {
          id: q.id,
          kind: q.kind,
          prompt: q.prompt,
          options: q.options,
          correctIndexes: q.correctIndexes,
          acceptedAnswers: q.acceptedAnswers,
          numericAnswer: q.numericAnswer,
          tolerance: q.tolerance,
          explanation: q.explanation,
          marks: q.marks,
          difficulty: showDifficulty ? levelOf(q.difficulty) : null,
          answer: a ? { selected: a.selected, text: a.text } : null,
          answered: isAnswered(q.kind, a),
          correct: a?.correct ?? false,
          earned: a?.earned ?? 0,
          pending: a?.pending ?? false,
          feedback: a?.feedback ?? null,
          timedOut: a?.timedOut ?? false,
        };
      })
    : [];
  return {
    attemptId: attempt.id,
    itemId: item.id,
    title: item.title,
    status: attempt.status,
    submittedAt: attempt.submittedAt?.toISOString() ?? null,
    usedSec: attempt.usedSec,
    visible,
    hiddenReason: visible
      ? null
      : quiz.showResults === 'never'
        ? 'Your teacher keeps the results of this quiz private.'
        : 'Your score shows here once the quiz closes.',
    score: visible ? attempt.score : null,
    maxScore: visible ? attempt.maxScore : null,
    percent: visible ? percentOf(attempt.score, attempt.maxScore) : null,
    correctCount: visible ? attempt.correctCount : null,
    questionCount: attempt.questionCount,
    needsGrading: attempt.needsGrading,
    passMarkPct: quiz.passMarkPct,
    passed: visible ? attempt.passed : null,
    byDifficulty: visible && showDifficulty ? attempt.byDifficulty : null,
    attemptsUsed: all.length,
    attemptsAllowed: quiz.attemptsAllowed,
    canRetry,
    review,
  };
}

// ---------------------------------------------------------------- student lists

export interface StudentQuizRow {
  itemId: string;
  /** The (teacher, workspace) that owns the quiz — lets callers scope rows per teacher (e.g. the student home). */
  teacherId: string;
  orgId: string;
  title: string;
  teacherName: string;
  dueAt: Date | null;
  questionCount: number;
  totalMarks: number;
  timeLabel: string;
  difficulty: 'easy' | 'medium' | 'hard' | null;
  attemptsUsed: number;
  attemptsAllowed: number;
  inProgressAttemptId: string | null;
  lastAttemptId: string | null;
  /** Best percent when results are visible. */
  bestPercent: number | null;
  state: 'todo' | 'in_progress' | 'done' | 'closed';
}

export async function listStudentQuizzes(ctx: StudentContext): Promise<StudentQuizRow[]> {
  const db = getDb();
  const now = new Date();
  const shared = await loadStudentItems(ctx, { kind: 'quiz' }, db);
  const rows: StudentQuizRow[] = [];
  for (const s of shared) {
    const { quiz, questions } = await loadQuiz(s.item.orgId, s.item.id, db);
    const attempts = await db
      .select()
      .from(quizAttempts)
      .where(and(eq(quizAttempts.quizId, quiz.id), eq(quizAttempts.studentId, s.studentId)))
      .orderBy(asc(quizAttempts.attemptNo));
    const closes = closesAt(quiz, s.share);
    const visible = await visibleNow(quiz, now, db);
    let inProgress = attempts.find((a) => a.status === 'in_progress') ?? null;
    if (inProgress) {
      const after = await expireIfDue(inProgress, questions, quiz, now);
      if (after.status !== 'in_progress') inProgress = null;
    }
    const finished = attempts.filter((a) => a.id !== inProgress?.id);
    const percents = finished
      .map((a) => percentOf(a.score, a.maxScore))
      .filter((p): p is number => p !== null);
    const closed = !!closes && closes <= now;
    rows.push({
      itemId: s.item.id,
      teacherId: s.item.ownerId,
      orgId: s.item.orgId,
      title: s.item.title,
      teacherName: s.teacherName,
      dueAt: closes,
      questionCount: questions.length,
      totalMarks: questions.reduce((n, q) => n + q.marks, 0),
      timeLabel: timeLabel(quiz, questions),
      difficulty: s.features.has('difficulty') ? overallLevel(questions) : null,
      attemptsUsed: finished.length,
      attemptsAllowed: quiz.attemptsAllowed,
      inProgressAttemptId: inProgress?.id ?? null,
      lastAttemptId: finished.at(-1)?.id ?? null,
      bestPercent: visible && percents.length ? Math.max(...percents) : null,
      state: inProgress ? 'in_progress' : finished.length ? 'done' : closed ? 'closed' : 'todo',
    });
  }
  return rows.sort((a, b) => {
    const rank = { in_progress: 0, todo: 1, done: 2, closed: 3 } as const;
    return (
      rank[a.state] - rank[b.state] || (a.dueAt?.getTime() ?? Infinity) - (b.dueAt?.getTime() ?? Infinity)
    );
  });
}

export interface QuizIntro {
  itemId: string;
  title: string;
  instructions: string | null;
  teacherName: string;
  topicIds: string[];
  /** Names of the quiz's topics (the item's topics, else the questions' topics), in order. */
  topicNames: string[];
  questionCount: number;
  totalMarks: number;
  timeLabel: string;
  timerMode: TimerMode;
  attemptsAllowed: number;
  attemptsUsed: number;
  closesAt: Date | null;
  passMarkPct: number | null;
  showDifficulty: boolean;
  difficulty: 'easy' | 'medium' | 'hard' | null;
  mix: { easy: number; medium: number; hard: number } | null;
  inProgressAttemptId: string | null;
  attempts: {
    id: string;
    attemptNo: number;
    submittedAt: Date | null;
    percent: number | null;
    status: string;
    needsGrading: boolean;
  }[];
  canStart: boolean;
  blockedReason: string | null;
  message: string | null;
}

export async function getQuizIntro(ctx: StudentContext, itemId: string): Promise<QuizIntro> {
  const db = getDb();
  const now = new Date();
  const { shared, quiz, questions } = await loadAccess(ctx, itemId, db);
  const attempts = await db
    .select()
    .from(quizAttempts)
    .where(and(eq(quizAttempts.quizId, quiz.id), eq(quizAttempts.studentId, shared.studentId)))
    .orderBy(asc(quizAttempts.attemptNo));
  let inProgress = attempts.find((a) => a.status === 'in_progress') ?? null;
  if (inProgress && (await expireIfDue(inProgress, questions, quiz, now)).status !== 'in_progress')
    inProgress = null;
  const closes = closesAt(quiz, shared.share);
  const visible = await visibleNow(quiz, now, db);
  const used = attempts.filter((a) => a.id !== inProgress?.id).length;
  const closed = !!closes && closes <= now;
  const outOfAttempts = quiz.attemptsAllowed > 0 && used >= quiz.attemptsAllowed;
  const showDifficulty = shared.features.has('difficulty');
  const mix = mixOf(questions);
  const topicNames = await topicNamesOf(shared.item.orgId, quizTopicIds(shared.item.topicIds, questions), db);
  return {
    itemId: shared.item.id,
    title: shared.item.title,
    instructions: quiz.instructions,
    teacherName: shared.teacherName,
    topicIds: shared.item.topicIds,
    topicNames,
    questionCount: questions.length,
    totalMarks: questions.reduce((n, q) => n + q.marks, 0),
    timeLabel: timeLabel(quiz, questions),
    timerMode: quiz.timerMode,
    attemptsAllowed: quiz.attemptsAllowed,
    attemptsUsed: used,
    closesAt: closes,
    passMarkPct: quiz.passMarkPct,
    showDifficulty,
    difficulty: showDifficulty ? overallLevel(questions) : null,
    mix: showDifficulty ? { easy: mix.easy, medium: mix.medium, hard: mix.hard } : null,
    inProgressAttemptId: inProgress?.id ?? null,
    attempts: attempts
      .filter((a) => a.id !== inProgress?.id)
      .map((a) => ({
        id: a.id,
        attemptNo: a.attemptNo,
        submittedAt: a.submittedAt,
        percent: visible ? percentOf(a.score, a.maxScore) : null,
        status: a.status,
        needsGrading: a.needsGrading,
      })),
    canStart: !!inProgress || (!closed && !outOfAttempts && questions.length > 0),
    blockedReason: inProgress
      ? null
      : closed
        ? 'This quiz is closed.'
        : outOfAttempts
          ? quiz.attemptsAllowed === 1
            ? 'You have already taken this quiz.'
            : 'You have used all your attempts.'
          : questions.length === 0
            ? 'This quiz has no questions yet.'
            : null,
    message: shared.share.message,
  };
}

async function topicNamesOf(orgId: string, ids: readonly string[], db: Db): Promise<string[]> {
  if (!ids.length) return [];
  const rows = await db
    .select({ id: topics.id, name: topics.name })
    .from(topics)
    .where(and(eq(topics.orgId, orgId), inArray(topics.id, [...ids])));
  const byId = new Map(rows.map((r) => [r.id, r.name]));
  return ids.flatMap((id) => byId.get(id) ?? []);
}

/** Auto-submit job body: finalizes the attempt if it is still open after its deadline. */
export async function autoSubmitIfExpired(
  attemptId: string,
  now = new Date(),
): Promise<'submitted' | 'skipped'> {
  const db = getDb();
  const [attempt] = await db.select().from(quizAttempts).where(eq(quizAttempts.id, attemptId)).limit(1);
  if (!attempt || attempt.status !== 'in_progress') return 'skipped';
  if (!isPastDeadline(attempt.deadlineAt, now)) {
    const { quiz, questions } = await loadQuiz(attempt.orgId, attempt.contentItemId, db);
    const after = await expireIfDue(attempt, questions, quiz, now);
    return after.status === 'in_progress' ? 'skipped' : 'submitted';
  }
  await finalizeAttempt(attempt.id, { auto: true, now });
  return 'submitted';
}
