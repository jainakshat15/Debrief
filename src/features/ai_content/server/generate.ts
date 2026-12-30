import 'server-only';
import { and, eq } from 'drizzle-orm';
import { contentItems, organizations, type ContentBody, type ContentGeneration } from '@/db/schema';
import { aiCallerForTeacher, generateObject, type AiCaller } from '@/lib/ai';
import type { TeacherContext } from '@/lib/context';
import { getDb, withTransaction } from '@/lib/db';
import { conflict, featureDisabled, isAppError, notFound } from '@/lib/errors';
import { isEnabled, isFeatureEnabledFor, requireFeature } from '@/lib/features';
import { enqueue, isJobWaiting } from '@/lib/jobs';
import { logger } from '@/lib/logger';
import { track } from '@/lib/usage';
import { levelOf, shiftLevel, type DifficultyChoice } from '@/features/difficulty';
import { getOwnedItem, type ContentItemRow } from '@/features/content_library';
import { createQuizShell, loadQuiz, QUESTION_KIND_LABELS, questionOf, setQuizQuestions, type QuestionData } from '@/features/quizzes';
import { cleanList, distribute, sanitizeQuestions } from '../lib/sanitize';
import {
  aiFlashcardsSchema,
  aiPracticeSchema,
  aiQuestionsSchema,
  aiQuizSchema,
  aiSectionsSchema,
  draftQuestionsSchema,
  refineSchema,
  regenerateQuestionSchema,
  startGenerationSchema,
  TONES,
  type DraftQuestionsInput,
  type GeneratableType,
  type GenerationRequest,
  type RefineInput,
  type RegenerateQuestionInput,
  type StartGenerationInput,
} from '../schemas';
import { classMaterial, fitMaterial, textMaterial, topicMaterial, topicNames, type SourceMaterial } from './source';

const TYPE_LABEL: Record<GeneratableType, string> = {
  quiz: 'Quiz',
  notes: 'Study notes',
  flashcards: 'Flashcards',
  practice: 'Practice set',
  cheatsheet: 'Cheat sheet',
  case_study: 'Case study',
};

const SYSTEM = [
  'You write learning material for a teacher’s students. Be accurate, clear and specific to the material given.',
  'Use plain words and short sentences. Use Markdown in note bodies (headings, lists, `code`, tables) but never HTML.',
  'Only use facts from the material or well-established knowledge of the topic. Never invent quotes or names.',
  'Reply with JSON that matches the schema exactly.',
].join(' ');

function levelLine(difficulty: DifficultyChoice | null | undefined, difficultyOn: boolean): string {
  if (!difficultyOn || !difficulty) return '';
  if (difficulty === 'mixed') return 'Spread the difficulty from easy to hard (about 30% easy, 40% medium, 30% hard) and set each item’s difficulty.';
  return `Pitch everything at ${difficulty} difficulty and set difficulty to "${difficulty}".`;
}

function topicPlan(count: number, material: SourceMaterial, topicIds: readonly string[], weights?: Record<string, number>) {
  const named = topicIds.flatMap((id) => material.topics.find((t) => t.id === id) ?? []);
  if (named.length < 2) return '';
  const plan = distribute(
    count,
    named.map((t) => t.id),
    weights,
  ).filter((p) => p.n > 0);
  return `Cover the topics in this proportion: ${plan
    .map((p) => `${material.topics.find((t) => t.id === p.id)?.name ?? p.id}: ${p.n}`)
    .join(', ')}. Set "topic" to the topic name.`;
}

function questionRules(kinds: readonly string[]) {
  return [
    `Question types to use (mix them): ${kinds.map((k) => `${k} (${QUESTION_KIND_LABELS[k as keyof typeof QUESTION_KIND_LABELS]})`).join(', ')}.`,
    'single: 4 options, exactly one correct index. multi: 4–5 options, two or more correct indexes.',
    'true_false: options ["True","False"], correctIndexes [0] for true or [1] for false.',
    'short: options [], acceptedAnswers lists every acceptable short answer. numeric: numericAnswer and tolerance.',
    'long: open question marked by the teacher; put a model answer in explanation.',
    'Every question gets a one or two sentence explanation shown after the student answers.',
  ].join(' ');
}

/** The material, cut to what the teacher's AI can read at once. */
async function loadMaterial(
  orgId: string,
  teacherId: string,
  req: MaterialRequest,
): Promise<SourceMaterial> {
  return fitMaterial(teacherId, await readMaterial(orgId, teacherId, req));
}

type MaterialRequest = Pick<GenerationRequest, 'source' | 'classId' | 'topicIds' | 'weights' | 'text'>;

async function readMaterial(
  orgId: string,
  teacherId: string,
  req: MaterialRequest,
): Promise<SourceMaterial> {
  if (req.source === 'class' && req.classId) {
    const m = await classMaterial(orgId, teacherId, req.classId);
    if (req.topicIds.length && (await isFeatureEnabledFor({ teacherId, orgId }, 'syllabus'))) {
      const extra = await topicNames(orgId, req.topicIds);
      for (const t of extra) if (!m.topics.some((x) => x.id === t.id)) m.topics.push(t);
    }
    return m;
  }
  if (req.source === 'topic') return topicMaterial(orgId, teacherId, req.topicIds, req.weights);
  return textMaterial(req.text ?? '');
}

// ---------------------------------------------------------------- core generation (pure-ish: AI call + repair)

export interface GeneratedContent {
  title: string;
  body: ContentBody;
  questions: QuestionData[] | null;
  repaired: boolean;
  model: string;
}

export async function generateContent(
  caller: AiCaller,
  req: GenerationRequest,
  material: SourceMaterial,
  options: { difficultyOn: boolean; signal?: AbortSignal },
): Promise<GeneratedContent> {
  const common = [
    `Write: ${TYPE_LABEL[req.type]}.`,
    `Tone: ${TONES[req.tone]}.`,
    levelLine(req.difficulty, options.difficultyOn),
    req.instructions ? `Teacher's instructions: ${req.instructions}` : '',
    '',
    material.text,
  ]
    .filter((l) => l !== '')
    .join('\n');
  const task = `ai_content.generate_${req.type}`;
  const base = { feature: 'ai_content' as const, task, caller, kind: 'generate' as const, system: SYSTEM, signal: options.signal, temperature: 0.4 };
  const fallbackTitle = `${TYPE_LABEL[req.type]} · ${material.label}`.slice(0, 120);

  if (req.type === 'quiz') {
    const res = await generateObject({
      ...base,
      schema: aiQuizSchema,
      schemaName: 'quiz',
      prompt: `${common}\n\nWrite ${req.count} questions. ${questionRules(req.questionKinds)} ${topicPlan(req.count, material, req.topicIds, req.weights)}`,
      maxTokens: 6_000,
    });
    const { questions } = sanitizeQuestions(res.object.questions, {
      count: req.count,
      difficulty: req.difficulty,
      difficultyOn: options.difficultyOn,
      topics: material.topics,
    });
    if (!questions.length) throw unusable();
    return { title: clean(res.object.title) || fallbackTitle, body: { type: 'quiz' }, questions, repaired: res.repaired, model: res.model };
  }
  if (req.type === 'flashcards') {
    const res = await generateObject({
      ...base,
      schema: aiFlashcardsSchema,
      schemaName: 'flashcards',
      prompt: `${common}\n\nWrite ${req.count} flashcards: a term or question on the front, a short answer on the back. ${topicPlan(req.count, material, req.topicIds, req.weights)}`,
    });
    const cards = cleanList(
      res.object.cards.map((c) => ({
        front: clean(c.front),
        back: c.back.trim(),
        topicId: material.topics.find((t) => t.name.toLowerCase() === clean(c.topic).toLowerCase())?.id ?? null,
      })),
      (c) => !!c.front && !!c.back,
      req.count,
    );
    if (!cards.length) throw unusable();
    return { title: clean(res.object.title) || fallbackTitle, body: { type: 'flashcards', cards }, questions: null, repaired: res.repaired, model: res.model };
  }
  if (req.type === 'practice') {
    const res = await generateObject({
      ...base,
      schema: aiPracticeSchema,
      schemaName: 'practice_set',
      prompt: `${common}\n\nWrite ${req.count} practice problems to work through, each with a hint and a worked solution in Markdown.`,
    });
    const problems = cleanList(
      res.object.problems.map((p) => ({
        prompt: p.prompt.trim(),
        hint: p.hint?.trim() || undefined,
        solution: p.solution?.trim() || undefined,
      })),
      (p) => !!p.prompt,
      req.count,
    );
    if (!problems.length) throw unusable();
    return { title: clean(res.object.title) || fallbackTitle, body: { type: 'practice', problems }, questions: null, repaired: res.repaired, model: res.model };
  }
  const shape =
    req.type === 'notes'
      ? `Write study notes in ${req.count} sections. Each section has a heading and a Markdown body with examples.`
      : req.type === 'cheatsheet'
        ? `Write a one-page cheat sheet in ${req.count} short sections: formulas, rules, key facts, common mistakes. Use Markdown lists and tables.`
        : `Write a case study: a realistic scenario in ${Math.max(2, req.count)} sections (background, what happened, the decision) and finish with a section of questions to think through.`;
  const res = await generateObject({ ...base, schema: aiSectionsSchema, schemaName: req.type, prompt: `${common}\n\n${shape}` });
  const sections = cleanList(
    res.object.sections.map((s) => ({ heading: clean(s.heading), body: s.body.trim() })),
    (s) => !!s.heading || !!s.body,
    60,
  );
  if (!sections.length) throw unusable();
  return {
    title: clean(res.object.title) || fallbackTitle,
    body: { type: req.type, sections },
    questions: null,
    repaired: res.repaired,
    model: res.model,
  };
}

function clean(s: string | null | undefined) {
  return (s ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
}

function unusable() {
  return conflict('The AI didn’t write anything we could use. Try again, or add more detail.');
}

// ---------------------------------------------------------------- start (action) + run (job)

/**
 * Creates the draft item straight away (state `queued`) and runs the AI as a background job; the page shows progress
 * from the item's `generation` field. Results land as drafts for the teacher to review.
 */
export async function startGeneration(ctx: TeacherContext, raw: StartGenerationInput): Promise<{ itemId: string }> {
  requireFeature(ctx, 'ai_content');
  const req = startGenerationSchema.parse(raw);
  if (req.type === 'quiz' && !isEnabled(ctx, 'quizzes')) throw featureDisabled('quizzes');
  if (req.source === 'class' && req.classId) await classMaterial(ctx.orgId, ctx.userId, req.classId);
  if (req.source === 'topic') await topicMaterial(ctx.orgId, ctx.userId, req.topicIds, req.weights);
  const difficulty = isEnabled(ctx, 'difficulty') ? (req.difficulty ?? null) : null;
  const now = new Date().toISOString();
  const generation: ContentGeneration = {
    history: [],
    weights: req.weights,
    state: 'queued',
    progress: 5,
    message: 'Waiting to start',
    request: {
      type: req.type,
      source: req.source,
      classId: req.classId ?? null,
      topicIds: req.topicIds,
      text: req.text ?? null,
      count: req.count,
      questionKinds: req.questionKinds,
      difficulty,
      tone: req.tone,
      instructions: req.instructions ?? null,
    },
    startedAt: now,
  };
  const itemId = await withTransaction(async (tx) => {
    const [item] = await tx
      .insert(contentItems)
      .values({
        orgId: ctx.orgId,
        ownerId: ctx.userId,
        type: req.type,
        source: 'ai',
        status: 'draft',
        title: req.title?.trim() || `${TYPE_LABEL[req.type]} (writing…)`,
        classId: req.source === 'class' ? (req.classId ?? null) : null,
        subjectId: req.subjectId ?? null,
        chapterId: req.chapterId ?? null,
        topicIds: req.topicIds,
        difficulty: difficulty && difficulty !== 'mixed' && req.type !== 'quiz' ? difficulty : null,
        body: req.type === 'quiz' ? { type: 'quiz' } : null,
        generation,
      })
      .returning({ id: contentItems.id });
    if (!item) throw new Error('insert failed');
    if (req.type === 'quiz') await createQuizShell(ctx.orgId, item.id, tx);
    await enqueue(
      'ai_content.generate',
      { itemId: item.id },
      { dedupeKey: `ai_content.generate:${item.id}:${now}`, orgId: ctx.orgId, teacherId: ctx.userId, db: tx },
    );
    return item.id;
  });
  await track(ctx, 'ai_content.generation_started', { type: req.type, source: req.source, count: req.count });
  return { itemId };
}

async function setGeneration(itemId: string, patch: Partial<ContentGeneration>, extra: Partial<ContentItemRow> = {}) {
  const db = getDb();
  const [row] = await db.select({ generation: contentItems.generation }).from(contentItems).where(eq(contentItems.id, itemId));
  const next: ContentGeneration = { history: [], ...(row?.generation ?? {}), ...patch };
  await db.update(contentItems).set({ ...extra, generation: next }).where(eq(contentItems.id, itemId));
}

/** Shown on a draft whose job found the feature turned off (the teacher can try again once it's back on). */
export const SKIPPED_AI_OFF = 'AI-made content was turned off before the AI started on this draft. Turn it on and try again.';
export const SKIPPED_QUIZZES_OFF = 'Quizzes were turned off before the AI started on this quiz. Turn them on and try again.';

/**
 * Which feature (if any) blocks this run for the owning teacher. Checked here rather than by the job runner so the
 * draft can be marked `skipped` instead of staying "queued".
 */
async function blockedBy(item: ContentItemRow, type: string): Promise<string | null> {
  const owner = { teacherId: item.ownerId, orgId: item.orgId };
  if (!(await isFeatureEnabledFor(owner, 'ai_content'))) return SKIPPED_AI_OFF;
  if (type === 'quiz' && !(await isFeatureEnabledFor(owner, 'quizzes'))) return SKIPPED_QUIZZES_OFF;
  return null;
}

/**
 * Job body: writes the content into the draft. Failures are recorded on the item (the teacher can try again). When
 * `ai_content` (or `quizzes` for a quiz) is off for the owner, nothing is generated and the draft is marked `skipped`.
 */
export async function runGeneration(itemId: string, signal?: AbortSignal): Promise<'done' | 'failed' | 'skipped'> {
  const db = getDb();
  const [item] = await db.select().from(contentItems).where(eq(contentItems.id, itemId)).limit(1);
  const req = item?.generation?.request;
  if (!item || !req || item.status === 'archived') return 'skipped';
  if (item.generation?.state === 'done' || item.generation?.state === 'skipped') return 'skipped';
  if (req.type === 'file' || req.type === 'link') return 'skipped';
  const blocked = await blockedBy(item, req.type);
  if (blocked) {
    await setGeneration(itemId, {
      state: 'skipped',
      progress: 0,
      message: null,
      error: blocked,
      finishedAt: new Date().toISOString(),
    });
    logger.info({ itemId }, 'ai_content: feature off, draft skipped');
    return 'skipped';
  }
  try {
    await setGeneration(itemId, { state: 'running', progress: 15, message: 'Reading the material', error: null });
    const [org] = await db.select({ aiMaxTier: organizations.aiMaxTier }).from(organizations).where(eq(organizations.id, item.orgId));
    const caller = await aiCallerForTeacher(item.ownerId, item.orgId, org?.aiMaxTier ?? null);
    const parsed = startGenerationSchema.parse({
      type: req.type,
      source: req.source,
      classId: req.classId ?? null,
      topicIds: req.topicIds ?? [],
      weights: item.generation?.weights,
      text: req.text ?? null,
      count: req.count,
      questionKinds: req.questionKinds ?? ['single'],
      difficulty: req.difficulty ?? null,
      tone: req.tone ?? 'friendly',
      instructions: req.instructions ?? null,
    });
    const material = await loadMaterial(item.orgId, item.ownerId, parsed);
    await setGeneration(itemId, { progress: 40, message: 'Writing' });
    const difficultyOn = await isFeatureEnabledFor({ teacherId: item.ownerId, orgId: item.orgId }, 'difficulty');
    const out = await generateContent(caller, parsed, material, { difficultyOn, signal });
    await setGeneration(itemId, { progress: 85, message: 'Checking the answers' });
    if (out.questions) await setQuizQuestions(item.orgId, item.id, out.questions);
    const title = item.title.endsWith('(writing…)') ? out.title : item.title;
    await setGeneration(
      itemId,
      {
        state: 'done',
        progress: 100,
        message: null,
        model: out.model,
        tier: caller.aiTier.key,
        repaired: out.repaired,
        finishedAt: new Date().toISOString(),
      },
      { title, ...(out.questions ? {} : { body: out.body }) },
    );
    return 'done';
  } catch (error) {
    if (isJobWaiting(error)) {
      await setGeneration(itemId, { progress: 40, message: 'Waiting for the AI on your computer' });
      throw error;
    }
    const message = isAppError(error) ? error.message : 'Something went wrong while writing. Try again.';
    logger.warn({ err: error, itemId }, 'ai_content: generation failed');
    await setGeneration(itemId, { state: 'failed', progress: 100, message: null, error: message, finishedAt: new Date().toISOString() });
    return 'failed';
  }
}

/** Runs a failed generation again. */
export async function retryGeneration(ctx: TeacherContext, itemId: string): Promise<void> {
  requireFeature(ctx, 'ai_content');
  const item = await getOwnedItem(ctx, itemId);
  if (!item.generation?.request) throw notFound('Generation');
  if (item.generation.state === 'queued' || item.generation.state === 'running') return;
  await setGeneration(item.id, { state: 'queued', progress: 5, message: 'Waiting to start', error: null });
  await enqueue('ai_content.generate', { itemId: item.id }, {
    dedupeKey: `ai_content.generate:${item.id}:${Date.now()}`,
    orgId: ctx.orgId,
    teacherId: ctx.userId,
  });
}

export interface GenerationStatus {
  state: NonNullable<ContentGeneration['state']> | null;
  progress: number;
  message: string | null;
  error: string | null;
  title: string;
}

export async function getGenerationStatus(ctx: TeacherContext, itemId: string): Promise<GenerationStatus> {
  requireFeature(ctx, 'ai_content');
  const item = await getOwnedItem(ctx, itemId);
  return {
    state: item.generation?.state ?? null,
    progress: item.generation?.progress ?? 0,
    message: item.generation?.message ?? null,
    error: item.generation?.error ?? null,
    title: item.title,
  };
}

// ---------------------------------------------------------------- quiz builder helpers (not saved)

export async function draftQuizQuestions(ctx: TeacherContext, raw: DraftQuestionsInput): Promise<QuestionData[]> {
  requireFeature(ctx, 'ai_content');
  requireFeature(ctx, 'quizzes');
  const input = draftQuestionsSchema.parse(raw);
  const material = input.classId
    ? await loadMaterial(ctx.orgId, ctx.userId, { source: 'class', classId: input.classId, topicIds: input.topicIds, weights: input.weights, text: null })
    : input.topicIds.length
      ? await fitMaterial(ctx.userId, await topicMaterial(ctx.orgId, ctx.userId, input.topicIds, input.weights))
      : null;
  if (!material) throw conflict('Pick at least one topic for the AI.');
  const difficultyOn = isEnabled(ctx, 'difficulty');
  const res = await generateObject({
    feature: 'ai_content',
    task: 'ai_content.draft_questions',
    caller: ctx,
    system: SYSTEM,
    schema: aiQuestionsSchema,
    schemaName: 'questions',
    prompt: [
      `Write ${input.count} quiz questions.`,
      questionRules(input.kinds),
      topicPlan(input.count, material, input.topicIds, input.weights),
      levelLine(input.difficulty ?? 'mixed', difficultyOn),
      input.avoid.length ? `Don't repeat these existing questions:\n${input.avoid.map((a) => `- ${a}`).join('\n')}` : '',
      '',
      material.text,
    ]
      .filter(Boolean)
      .join('\n'),
    maxTokens: 6_000,
  });
  const { questions } = sanitizeQuestions(res.object.questions, {
    count: input.count,
    difficulty: input.difficulty ?? 'mixed',
    difficultyOn,
    topics: material.topics,
  });
  if (!questions.length) throw unusable();
  await track(ctx, 'ai_content.questions_drafted', { count: questions.length });
  return questions;
}

export async function regenerateQuestion(ctx: TeacherContext, raw: RegenerateQuestionInput): Promise<QuestionData> {
  requireFeature(ctx, 'ai_content');
  requireFeature(ctx, 'quizzes');
  const input = regenerateQuestionSchema.parse(raw);
  const ids = [...new Set([...(input.topicId ? [input.topicId] : []), ...input.topicIds])];
  const material = input.classId
    ? await loadMaterial(ctx.orgId, ctx.userId, { source: 'class', classId: input.classId, topicIds: ids, text: null })
    : ids.length
      ? await topicMaterial(ctx.orgId, ctx.userId, ids, undefined)
      : textMaterial(input.prompt || 'General knowledge question');
  const difficultyOn = isEnabled(ctx, 'difficulty');
  const target =
    input.instruction === 'easier'
      ? shiftLevel(input.difficulty, -1)
      : input.instruction === 'harder'
        ? shiftLevel(input.difficulty, 1)
        : (levelOf(input.difficulty) ?? 'medium');
  const res = await generateObject({
    feature: 'ai_content',
    task: 'ai_content.regenerate_question',
    caller: ctx,
    system: SYSTEM,
    schema: aiQuestionsSchema,
    schemaName: 'questions',
    prompt: [
      `Write 1 new ${input.kind} question to replace this one: "${input.prompt}".`,
      input.instruction === 'easier' ? 'Make it easier.' : input.instruction === 'harder' ? 'Make it harder.' : 'Ask about the same idea in a different way.',
      questionRules([input.kind]),
      difficultyOn ? `Set difficulty to "${target}".` : '',
      '',
      material.text,
    ]
      .filter(Boolean)
      .join('\n'),
  });
  const { questions } = sanitizeQuestions(res.object.questions, {
    count: 1,
    difficulty: difficultyOn ? target : null,
    difficultyOn,
    topics: material.topics,
  });
  const q = questions[0];
  if (!q) throw unusable();
  return { ...q, topicId: q.topicId ?? input.topicId ?? null };
}

// ---------------------------------------------------------------- refine a saved item

export async function refineItem(ctx: TeacherContext, raw: RefineInput): Promise<{ itemId: string; note: string }> {
  requireFeature(ctx, 'ai_content');
  const input = refineSchema.parse(raw);
  const item = await getOwnedItem(ctx, input.itemId);
  if (item.type === 'file' || item.type === 'link') throw conflict('The AI can’t change uploaded files or links.');
  if (item.generation?.state === 'queued' || item.generation?.state === 'running') {
    throw conflict('The AI is still writing this. Try again in a moment.');
  }
  const difficultyOn = isEnabled(ctx, 'difficulty');
  const ask = {
    easier: 'Make it easier: simpler words, more scaffolding, fewer tricky distractors.',
    harder: 'Make it harder: deeper reasoning, multi-step problems, closer distractors.',
    shorter: 'Make it shorter: keep the most important parts, remove about a third.',
    examples: 'Add a worked example or concrete illustration to each part.',
    regenerate: 'Write it again from scratch on the same topics, with fresh wording.',
    custom: input.prompt ?? '',
  }[input.instruction];
  const task = 'ai_content.refine';
  const base = { feature: 'ai_content' as const, task, caller: ctx, system: SYSTEM, temperature: 0.4 };

  if (item.type === 'quiz') {
    requireFeature(ctx, 'quizzes');
    const { questions } = await loadQuiz(ctx.orgId, item.id);
    const current = questions.map(questionOf);
    const res = await generateObject({
      ...base,
      schema: aiQuestionsSchema,
      schemaName: 'questions',
      prompt: `${ask}\nKeep the same number of questions unless asked otherwise. ${questionRules([...new Set(current.map((q) => q.kind))])}\n\nCurrent quiz (JSON):\n${JSON.stringify(
        current.map((q) => ({ kind: q.kind, prompt: q.prompt, options: q.options, correctIndexes: q.correctIndexes, acceptedAnswers: q.acceptedAnswers, numericAnswer: q.numericAnswer, explanation: q.explanation, difficulty: q.difficulty })),
      )}`,
      maxTokens: 6_000,
    });
    const topicRows = await topicNames(ctx.orgId, [...new Set(current.flatMap((q) => (q.topicId ? [q.topicId] : [])))]);
    let { questions: next } = sanitizeQuestions(res.object.questions, {
      count: 200,
      difficulty: null,
      difficultyOn,
      topics: topicRows,
    });
    if (!next.length) throw unusable();
    if (difficultyOn && (input.instruction === 'easier' || input.instruction === 'harder')) {
      const step = input.instruction === 'easier' ? -1 : 1;
      next = next.map((q, i) => ({ ...q, difficulty: shiftLevel(current[i]?.difficulty ?? q.difficulty, step) }));
    }
    // Keep marks and timers of questions in the same position.
    next = next.map((q, i) => ({ ...q, marks: current[i]?.marks ?? q.marks, timeLimitSec: current[i]?.timeLimitSec ?? null, topicId: q.topicId ?? current[i]?.topicId ?? null }));
    await setQuizQuestions(ctx.orgId, item.id, next);
    await appendHistory(ctx, item, ask);
    await track(ctx, 'ai_content.refined', { type: item.type, instruction: input.instruction });
    return { itemId: item.id, note: `${next.length} questions rewritten` };
  }

  const body = item.body;
  if (!body) throw conflict('There is nothing to change yet.');
  const prompt = `${ask}\n\nCurrent ${TYPE_LABEL[item.type as GeneratableType] ?? 'content'} (JSON):\n${JSON.stringify(body)}`;
  let next: ContentBody;
  if (body.type === 'flashcards') {
    const res = await generateObject({ ...base, schema: aiFlashcardsSchema, schemaName: 'flashcards', prompt });
    const cards = res.object.cards.map((c) => ({ front: clean(c.front), back: c.back.trim(), topicId: null })).filter((c) => c.front && c.back);
    if (!cards.length) throw unusable();
    next = { type: 'flashcards', cards };
  } else if (body.type === 'practice') {
    const res = await generateObject({ ...base, schema: aiPracticeSchema, schemaName: 'practice_set', prompt });
    const problems = res.object.problems
      .map((p) => ({ prompt: p.prompt.trim(), hint: p.hint?.trim() || undefined, solution: p.solution?.trim() || undefined }))
      .filter((p) => p.prompt);
    if (!problems.length) throw unusable();
    next = { type: 'practice', problems };
  } else if (body.type === 'notes' || body.type === 'cheatsheet' || body.type === 'case_study') {
    const res = await generateObject({ ...base, schema: aiSectionsSchema, schemaName: body.type, prompt });
    const sections = res.object.sections.map((s) => ({ heading: clean(s.heading), body: s.body.trim() })).filter((s) => s.heading || s.body);
    if (!sections.length) throw unusable();
    next = { type: body.type, sections };
  } else {
    throw conflict('The AI can’t change this kind of item.');
  }
  const level =
    difficultyOn && (input.instruction === 'easier' || input.instruction === 'harder')
      ? shiftLevel(item.difficulty, input.instruction === 'easier' ? -1 : 1)
      : levelOf(item.difficulty);
  await getDb()
    .update(contentItems)
    .set({ body: next, edited: true, difficulty: level })
    .where(and(eq(contentItems.orgId, ctx.orgId), eq(contentItems.id, item.id)));
  await appendHistory(ctx, item, ask);
  await track(ctx, 'ai_content.refined', { type: item.type, instruction: input.instruction });
  return { itemId: item.id, note: 'Updated' };
}

async function appendHistory(ctx: TeacherContext, item: ContentItemRow, prompt: string) {
  const generation: ContentGeneration = {
    history: [],
    ...(item.generation ?? {}),
  };
  generation.history = [...generation.history, { at: new Date().toISOString(), prompt }].slice(-30);
  await getDb()
    .update(contentItems)
    .set({ generation, edited: true })
    .where(and(eq(contentItems.orgId, ctx.orgId), eq(contentItems.id, item.id)));
}
