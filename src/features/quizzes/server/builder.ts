import 'server-only';
import { and, asc, eq, inArray, notInArray } from 'drizzle-orm';
import { chapters, classes, contentItems, quizAttempts, quizQuestions, quizzes, subjects, topics } from '@/db/schema';
import type { TeacherContext } from '@/lib/context';
import { getDb, withTransaction, type Db, type Tx } from '@/lib/db';
import { notFound, validation } from '@/lib/errors';
import { isEnabled, requireFeature } from '@/lib/features';
import { track } from '@/lib/usage';
import { overallLevel } from '@/features/difficulty';
import { getOwnedItem } from '@/features/content_library';
import {
  normalizeQuestion,
  saveQuizSchema,
  type QuestionData,
  type QuizSettings,
  type SaveQuizInput,
} from '../schemas';

export type QuizRow = typeof quizzes.$inferSelect;
export type QuizQuestionRow = typeof quizQuestions.$inferSelect;

export interface QuizForEdit {
  itemId: string;
  title: string;
  status: 'draft' | 'ready' | 'archived';
  source: 'ai' | 'upload' | 'manual';
  instructions: string | null;
  classId: string | null;
  subjectId: string | null;
  chapterId: string | null;
  topicIds: string[];
  settings: QuizSettings;
  questions: (QuestionData & { id: string })[];
  attemptCount: number;
  closedAt: Date | null;
}

export function settingsOf(quiz: QuizRow): QuizSettings {
  return {
    timerMode: quiz.timerMode,
    quizMinutes: quiz.quizMinutes,
    perQuestionSec: quiz.perQuestionSec,
    shuffleQuestions: quiz.shuffleQuestions,
    shuffleOptions: quiz.shuffleOptions,
    attemptsAllowed: quiz.attemptsAllowed,
    showResults: quiz.showResults,
    passMarkPct: quiz.passMarkPct,
  };
}

export function questionOf(row: QuizQuestionRow): QuestionData & { id: string } {
  return {
    id: row.id,
    kind: row.kind,
    prompt: row.prompt,
    options: row.options,
    correctIndexes: row.correctIndexes,
    acceptedAnswers: row.acceptedAnswers,
    numericAnswer: row.numericAnswer,
    tolerance: row.tolerance,
    marks: row.marks,
    explanation: row.explanation,
    hint: row.hint,
    timeLimitSec: row.timeLimitSec,
    difficulty: row.difficulty === 'mixed' ? null : row.difficulty,
    topicId: row.topicId,
    section: row.section,
  };
}

/** Quiz settings + questions (in order) for a content item in the org. */
export async function loadQuiz(
  orgId: string,
  itemId: string,
  db: Db | Tx = getDb(),
): Promise<{ quiz: QuizRow; questions: QuizQuestionRow[] }> {
  const [quiz] = await db
    .select()
    .from(quizzes)
    .where(and(eq(quizzes.orgId, orgId), eq(quizzes.contentItemId, itemId)))
    .limit(1);
  if (!quiz) throw notFound('Quiz');
  const questions = await db
    .select()
    .from(quizQuestions)
    .where(and(eq(quizQuestions.orgId, orgId), eq(quizQuestions.quizId, quiz.id)))
    .orderBy(asc(quizQuestions.position), asc(quizQuestions.createdAt));
  return { quiz, questions };
}

export async function getQuizForEdit(ctx: TeacherContext, itemId: string): Promise<QuizForEdit> {
  requireFeature(ctx, 'quizzes');
  const item = await getOwnedItem(ctx, itemId);
  if (item.type !== 'quiz') throw notFound('Quiz');
  const { quiz, questions } = await loadQuiz(ctx.orgId, item.id);
  const attempts = await getDb()
    .select({ id: quizAttempts.id })
    .from(quizAttempts)
    .where(and(eq(quizAttempts.orgId, ctx.orgId), eq(quizAttempts.quizId, quiz.id)));
  return {
    itemId: item.id,
    title: item.title,
    status: item.status,
    source: item.source,
    instructions: quiz.instructions,
    classId: item.classId,
    subjectId: item.subjectId,
    chapterId: item.chapterId,
    topicIds: item.topicIds,
    settings: settingsOf(quiz),
    questions: questions.map(questionOf),
    attemptCount: attempts.length,
    closedAt: quiz.closedAt,
  };
}

async function assertQuizRefs(
  ctx: TeacherContext,
  input: { classId?: string | null; subjectId?: string | null; chapterId?: string | null; topicIds: string[] },
  questionTopicIds: string[],
  tx: Tx,
) {
  const errors: Record<string, string[]> = {};
  if (input.classId) {
    const [c] = await tx
      .select({ id: classes.id })
      .from(classes)
      .where(and(eq(classes.orgId, ctx.orgId), eq(classes.id, input.classId), eq(classes.teacherId, ctx.userId)))
      .limit(1);
    if (!c) errors.classId = ['Pick one of your classes'];
  }
  if (input.subjectId) {
    const [s] = await tx
      .select({ id: subjects.id })
      .from(subjects)
      .where(and(eq(subjects.orgId, ctx.orgId), eq(subjects.id, input.subjectId)))
      .limit(1);
    if (!s) errors.subjectId = ['Pick a subject from your syllabus'];
  }
  if (input.chapterId) {
    const [c] = await tx
      .select({ id: chapters.id })
      .from(chapters)
      .where(and(eq(chapters.orgId, ctx.orgId), eq(chapters.id, input.chapterId)))
      .limit(1);
    if (!c) errors.chapterId = ['Pick a chapter from your syllabus'];
  }
  const all = [...new Set([...input.topicIds, ...questionTopicIds])];
  if (all.length) {
    const found = await tx
      .select({ id: topics.id })
      .from(topics)
      .where(and(eq(topics.orgId, ctx.orgId), inArray(topics.id, all)));
    if (found.length !== all.length) errors.topicIds = ['Pick topics from your syllabus'];
  }
  if (Object.keys(errors).length) throw validation(errors);
}

/**
 * Creates or updates a quiz: the content item, its settings and its questions (existing question ids are kept so
 * past attempts stay linked; removed questions are deleted). The item's difficulty is the questions' overall level.
 */
export async function saveQuiz(
  ctx: TeacherContext,
  raw: SaveQuizInput,
  options: { source?: 'ai' | 'manual' } = {},
): Promise<{ itemId: string }> {
  requireFeature(ctx, 'quizzes');
  const input = saveQuizSchema.parse(raw);
  let questions = input.questions.map(normalizeQuestion);
  if (!isEnabled(ctx, 'difficulty')) {
    // Difficulty is off: levels can't be set or changed (existing questions keep theirs for when it comes back).
    const known = new Map<string, (typeof questions)[number]['difficulty']>();
    const ids = questions.flatMap((q) => (q.id ? [q.id] : []));
    if (ids.length) {
      const rows = await getDb()
        .select({ id: quizQuestions.id, difficulty: quizQuestions.difficulty })
        .from(quizQuestions)
        .where(and(eq(quizQuestions.orgId, ctx.orgId), inArray(quizQuestions.id, ids)));
      for (const r of rows) known.set(r.id, r.difficulty as (typeof questions)[number]['difficulty']);
    }
    questions = questions.map((q) => ({ ...q, difficulty: (q.id ? known.get(q.id) : null) ?? null }));
  }
  const title = input.title.trim() || 'Untitled quiz';
  const level = overallLevel(questions);

  const itemId = await withTransaction(async (tx) => {
    await assertQuizRefs(
      ctx,
      input,
      questions.flatMap((q) => (q.topicId ? [q.topicId] : [])),
      tx,
    );
    let itemId: string;
    let quizId: string;
    if (input.itemId) {
      const item = await getOwnedItem(ctx, input.itemId, tx);
      if (item.type !== 'quiz') throw notFound('Quiz');
      itemId = item.id;
      await tx
        .update(contentItems)
        .set({
          title,
          status: input.status,
          classId: input.classId ?? null,
          subjectId: input.subjectId ?? null,
          chapterId: input.chapterId ?? null,
          topicIds: input.topicIds,
          difficulty: level,
          edited: true,
          description: input.instructions ?? null,
        })
        .where(and(eq(contentItems.orgId, ctx.orgId), eq(contentItems.id, item.id)));
      const { quiz } = await loadQuiz(ctx.orgId, item.id, tx);
      quizId = quiz.id;
      await tx
        .update(quizzes)
        .set({ ...input.settings, passMarkPct: input.settings.passMarkPct ?? null, instructions: input.instructions ?? null })
        .where(eq(quizzes.id, quiz.id));
    } else {
      const [item] = await tx
        .insert(contentItems)
        .values({
          orgId: ctx.orgId,
          ownerId: ctx.userId,
          type: 'quiz',
          source: options.source ?? 'manual',
          status: input.status,
          title,
          description: input.instructions ?? null,
          classId: input.classId ?? null,
          subjectId: input.subjectId ?? null,
          chapterId: input.chapterId ?? null,
          topicIds: input.topicIds,
          difficulty: level,
          body: { type: 'quiz' },
        })
        .returning({ id: contentItems.id });
      if (!item) throw new Error('insert failed');
      itemId = item.id;
      const [quiz] = await tx
        .insert(quizzes)
        .values({
          orgId: ctx.orgId,
          contentItemId: item.id,
          ...input.settings,
          passMarkPct: input.settings.passMarkPct ?? null,
          instructions: input.instructions ?? null,
        })
        .returning({ id: quizzes.id });
      if (!quiz) throw new Error('insert failed');
      quizId = quiz.id;
    }
    await replaceQuestions(ctx.orgId, quizId, questions, tx);
    return itemId;
  });
  await track(ctx, input.itemId ? 'quizzes.updated' : 'quizzes.created', {
    questions: questions.length,
    status: input.status,
  });
  return { itemId };
}

/** Writes the question list in order; keeps ids that already belong to this quiz. */
export async function replaceQuestions(orgId: string, quizId: string, questions: QuestionData[], tx: Tx) {
  const existing = await tx
    .select({ id: quizQuestions.id })
    .from(quizQuestions)
    .where(and(eq(quizQuestions.orgId, orgId), eq(quizQuestions.quizId, quizId)));
  const existingIds = new Set(existing.map((e) => e.id));
  const keepIds = questions.flatMap((q) => (q.id && existingIds.has(q.id) ? [q.id] : []));
  await tx
    .delete(quizQuestions)
    .where(
      and(
        eq(quizQuestions.orgId, orgId),
        eq(quizQuestions.quizId, quizId),
        keepIds.length ? notInArray(quizQuestions.id, keepIds) : undefined,
      ),
    );
  for (const [position, q] of questions.entries()) {
    const values = {
      position,
      kind: q.kind,
      prompt: q.prompt,
      options: q.options,
      correctIndexes: q.correctIndexes,
      acceptedAnswers: q.acceptedAnswers,
      numericAnswer: q.numericAnswer ?? null,
      tolerance: q.tolerance,
      marks: q.marks,
      explanation: q.explanation ?? null,
      hint: q.hint ?? null,
      timeLimitSec: q.timeLimitSec ?? null,
      difficulty: q.difficulty ?? null,
      topicId: q.topicId ?? null,
      section: q.section?.trim() || null,
    };
    if (q.id && existingIds.has(q.id)) {
      await tx.update(quizQuestions).set(values).where(eq(quizQuestions.id, q.id));
    } else {
      await tx.insert(quizQuestions).values({ orgId, quizId, ...values });
    }
  }
}

/** Settings row for a new quiz item (used when the AI makes a quiz). */
export async function createQuizShell(orgId: string, itemId: string, tx: Tx): Promise<void> {
  await tx.insert(quizzes).values({ orgId, contentItemId: itemId }).onConflictDoNothing();
}

/** Replaces a quiz's questions (AI generation and refinement) and refreshes the item's overall level. */
export async function setQuizQuestions(orgId: string, itemId: string, questions: QuestionData[]): Promise<void> {
  await withTransaction(async (tx) => {
    const { quiz } = await loadQuiz(orgId, itemId, tx);
    const normalized = questions.map((q) => normalizeQuestion({ ...q, id: null }));
    await replaceQuestions(orgId, quiz.id, normalized, tx);
    await tx
      .update(contentItems)
      .set({ difficulty: overallLevel(normalized) })
      .where(and(eq(contentItems.orgId, orgId), eq(contentItems.id, itemId)));
  });
}
