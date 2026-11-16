import 'server-only';
import { and, asc, count, desc, eq, inArray, isNull, ne } from 'drizzle-orm';
import {
  batches,
  chapters,
  classes,
  contentItems,
  contentProgress,
  contentShares,
  files,
  quizAttempts,
  quizQuestions,
  quizzes,
  students,
  subjects,
  topics,
  type ContentBody,
  type ContentGeneration,
  type ContentType,
} from '@/db/schema';
import type { TeacherContext } from '@/lib/context';
import { getDb, withTransaction, type Db } from '@/lib/db';
import { featureDisabled, notFound, validation } from '@/lib/errors';
import { isEnabled, requireFeature } from '@/lib/features';
import { track } from '@/lib/usage';
import { levelOf, type DifficultyLevel } from '@/features/difficulty';
import { CONTENT_TYPE_META, type LibraryStatus } from '../lib/content-types';
import { averageBestPercent } from '../lib/library-query';
import type { CreateItemInput, UpdateItemInput } from '../schemas';
import { createItemSchema, updateItemSchema } from '../schemas';
import { resolveAudience, type ShareTarget } from './audience';

export type ContentItemRow = typeof contentItems.$inferSelect;

/** Loads an item the teacher owns in the active workspace (else NOT_FOUND). Quizzes need `quizzes` on. */
export async function getOwnedItem(ctx: TeacherContext, itemId: string, db: Db = getDb()): Promise<ContentItemRow> {
  requireFeature(ctx, 'content_library');
  const [item] = await db
    .select()
    .from(contentItems)
    .where(
      and(
        eq(contentItems.orgId, ctx.orgId),
        eq(contentItems.id, itemId),
        eq(contentItems.ownerId, ctx.userId),
        ne(contentItems.status, 'archived'),
      ),
    )
    .limit(1);
  if (!item) throw notFound('Content');
  if (item.type === 'quiz' && !isEnabled(ctx, 'quizzes')) throw featureDisabled('quizzes');
  return item;
}

// ---------------------------------------------------------------- syllabus + classes (read directly, org-scoped)

export interface SyllabusTree {
  subjects: {
    id: string;
    name: string;
    chapters: { id: string; name: string; topics: { id: string; name: string }[] }[];
  }[];
}

/** The teacher's syllabus for pickers and folders; empty (no picker, no names) while `syllabus` is off. */
export async function loadSyllabusTree(ctx: TeacherContext, db: Db = getDb()): Promise<SyllabusTree> {
  if (!isEnabled(ctx, 'syllabus')) return { subjects: [] };
  const subs = await db
    .select({ id: subjects.id, name: subjects.name })
    .from(subjects)
    .where(and(eq(subjects.orgId, ctx.orgId), eq(subjects.ownerId, ctx.userId), isNull(subjects.archivedAt)))
    .orderBy(asc(subjects.position), asc(subjects.name));
  if (subs.length === 0) return { subjects: [] };
  const subIds = subs.map((s) => s.id);
  const chs = await db
    .select({ id: chapters.id, name: chapters.name, subjectId: chapters.subjectId })
    .from(chapters)
    .where(and(eq(chapters.orgId, ctx.orgId), inArray(chapters.subjectId, subIds)))
    .orderBy(asc(chapters.position));
  const tps = await db
    .select({ id: topics.id, name: topics.name, chapterId: topics.chapterId })
    .from(topics)
    .where(and(eq(topics.orgId, ctx.orgId), inArray(topics.subjectId, subIds)))
    .orderBy(asc(topics.position));
  return {
    subjects: subs.map((s) => ({
      ...s,
      chapters: chs
        .filter((c) => c.subjectId === s.id)
        .map((c) => ({
          id: c.id,
          name: c.name,
          topics: tps.filter((t) => t.chapterId === c.id).map((t) => ({ id: t.id, name: t.name })),
        })),
    })),
  };
}

export interface ClassOption {
  id: string;
  title: string;
  startsAt: Date;
  status: string;
  subjectId: string | null;
  chapterId: string | null;
  topicIds: string[];
}

export async function teacherClasses(ctx: TeacherContext, db: Db = getDb()): Promise<ClassOption[]> {
  const rows = await db
    .select({
      id: classes.id,
      title: classes.title,
      startsAt: classes.startsAt,
      status: classes.status,
      subjectId: classes.subjectId,
      chapterId: classes.chapterId,
      topicIds: classes.plannedTopicIds,
    })
    .from(classes)
    .where(and(eq(classes.orgId, ctx.orgId), eq(classes.teacherId, ctx.userId)))
    .orderBy(desc(classes.startsAt))
    .limit(200);
  return rows.map((r) => ({ ...r, status: String(r.status) }));
}

/** Validates that referenced class / subject / chapter / topics / folder belong to the workspace. */
async function assertRefs(
  ctx: TeacherContext,
  refs: {
    classId?: string | null;
    subjectId?: string | null;
    chapterId?: string | null;
    topicIds?: readonly string[];
    fileId?: string | null;
  },
  db: Db,
): Promise<void> {
  const errors: Record<string, string[]> = {};
  if (refs.classId) {
    const [c] = await db
      .select({ id: classes.id })
      .from(classes)
      .where(and(eq(classes.orgId, ctx.orgId), eq(classes.id, refs.classId), eq(classes.teacherId, ctx.userId)))
      .limit(1);
    if (!c) errors.classId = ['Pick one of your classes'];
  }
  if (refs.subjectId) {
    const [s] = await db
      .select({ id: subjects.id })
      .from(subjects)
      .where(and(eq(subjects.orgId, ctx.orgId), eq(subjects.id, refs.subjectId)))
      .limit(1);
    if (!s) errors.subjectId = ['Pick a subject from your syllabus'];
  }
  if (refs.chapterId) {
    const [c] = await db
      .select({ id: chapters.id })
      .from(chapters)
      .where(and(eq(chapters.orgId, ctx.orgId), eq(chapters.id, refs.chapterId)))
      .limit(1);
    if (!c) errors.chapterId = ['Pick a chapter from your syllabus'];
  }
  if (refs.topicIds?.length) {
    const found = await db
      .select({ id: topics.id })
      .from(topics)
      .where(and(eq(topics.orgId, ctx.orgId), inArray(topics.id, [...refs.topicIds])));
    if (found.length !== new Set(refs.topicIds).size) errors.topicIds = ['Pick topics from your syllabus'];
  }
  if (refs.fileId) {
    const [f] = await db
      .select({ id: files.id, ownerId: files.ownerId, status: files.status })
      .from(files)
      .where(and(eq(files.orgId, ctx.orgId), eq(files.id, refs.fileId)))
      .limit(1);
    if (!f || f.ownerId !== ctx.userId) errors.fileId = ['Upload the file again'];
  }
  if (Object.keys(errors).length) throw validation(errors);
}

// ---------------------------------------------------------------- library list

export interface LibraryRow {
  id: string;
  type: ContentType;
  title: string;
  description: string | null;
  source: 'ai' | 'upload' | 'manual';
  itemStatus: 'draft' | 'ready' | 'archived';
  status: LibraryStatus;
  difficulty: DifficultyLevel | null;
  subjectId: string | null;
  chapterId: string | null;
  topicIds: string[];
  topicNames: string[];
  classId: string | null;
  classTitle: string | null;
  phase: 'pre' | 'post' | null;
  batches: { id: string; name: string }[];
  audience: number;
  done: number;
  opened: number;
  /** Quizzes: questions; other types: unit count (cards, problems…). */
  count: number | null;
  /** Quizzes: average of students' best finished score in %, null when nobody finished (and for other types). */
  averagePercent: number | null;
  generation: ContentGeneration | null;
  createdAt: Date;
  updatedAt: Date;
}

function unitCount(body: ContentBody | null): number | null {
  if (!body) return null;
  switch (body.type) {
    case 'notes':
    case 'cheatsheet':
    case 'case_study':
      return body.sections.length;
    case 'flashcards':
      return body.cards.length;
    case 'practice':
      return body.problems.length;
    default:
      return null;
  }
}

/** Everything the teacher made in this workspace, with sharing and progress stats. */
export async function listLibrary(
  ctx: TeacherContext,
  options: { classId?: string } = {},
  db: Db = getDb(),
): Promise<LibraryRow[]> {
  requireFeature(ctx, 'content_library');
  const quizzesOn = isEnabled(ctx, 'quizzes');
  const conds = [
    eq(contentItems.orgId, ctx.orgId),
    eq(contentItems.ownerId, ctx.userId),
    ne(contentItems.status, 'archived'),
  ];
  if (!quizzesOn) conds.push(ne(contentItems.type, 'quiz'));
  if (options.classId) conds.push(eq(contentItems.classId, options.classId));
  const items = await db
    .select()
    .from(contentItems)
    .where(and(...conds))
    .orderBy(desc(contentItems.createdAt))
    .limit(1000);
  if (items.length === 0) return [];
  const ids = items.map((i) => i.id);

  const [shares, topicRows, classRows, progress, quizCounts, attempts] = await Promise.all([
    db
      .select({
        itemId: contentShares.contentItemId,
        audienceKind: contentShares.audienceKind,
        batchId: contentShares.batchId,
        studentId: contentShares.studentId,
        batchName: batches.name,
      })
      .from(contentShares)
      .leftJoin(batches, eq(batches.id, contentShares.batchId))
      .where(
        and(
          eq(contentShares.orgId, ctx.orgId),
          inArray(contentShares.contentItemId, ids),
          isNull(contentShares.revokedAt),
        ),
      ),
    (() => {
      // Syllabus topic names only while the teacher has `syllabus` on.
      const topicIds = isEnabled(ctx, 'syllabus') ? [...new Set(items.flatMap((i) => i.topicIds))] : [];
      return topicIds.length
        ? db
            .select({ id: topics.id, name: topics.name })
            .from(topics)
            .where(and(eq(topics.orgId, ctx.orgId), inArray(topics.id, topicIds)))
        : Promise.resolve([]);
    })(),
    (() => {
      const classIds = [...new Set(items.flatMap((i) => (i.classId ? [i.classId] : [])))];
      return classIds.length
        ? db
            .select({ id: classes.id, title: classes.title })
            .from(classes)
            .where(and(eq(classes.orgId, ctx.orgId), inArray(classes.id, classIds)))
        : Promise.resolve([]);
    })(),
    db
      .select({
        itemId: contentProgress.contentItemId,
        studentId: contentProgress.studentId,
        status: contentProgress.status,
      })
      .from(contentProgress)
      .where(and(eq(contentProgress.orgId, ctx.orgId), inArray(contentProgress.contentItemId, ids))),
    db
      .select({ itemId: quizzes.contentItemId, n: count(quizQuestions.id) })
      .from(quizzes)
      .leftJoin(quizQuestions, eq(quizQuestions.quizId, quizzes.id))
      .where(and(eq(quizzes.orgId, ctx.orgId), inArray(quizzes.contentItemId, ids)))
      .groupBy(quizzes.contentItemId),
    db
      .select({
        itemId: quizAttempts.contentItemId,
        studentId: quizAttempts.studentId,
        score: quizAttempts.score,
        maxScore: quizAttempts.maxScore,
      })
      .from(quizAttempts)
      .where(
        and(
          eq(quizAttempts.orgId, ctx.orgId),
          inArray(quizAttempts.contentItemId, ids),
          ne(quizAttempts.status, 'in_progress'),
        ),
      ),
  ]);

  const topicName = new Map(topicRows.map((t) => [t.id, t.name]));
  const classTitle = new Map(classRows.map((c) => [c.id, c.title]));
  const quizCount = new Map(quizCounts.map((q) => [q.itemId, Number(q.n)]));

  const rows: LibraryRow[] = [];
  for (const item of items) {
    const itemShares = shares.filter((s) => s.itemId === item.id);
    const audienceIds = new Set(
      await resolveAudience(
        ctx.orgId,
        itemShares.map<ShareTarget>((s) => ({
          audienceKind: s.audienceKind,
          batchId: s.batchId,
          studentId: s.studentId,
        })),
        db,
      ),
    );
    const doneIds = new Set(
      item.type === 'quiz'
        ? attempts.filter((a) => a.itemId === item.id).map((a) => a.studentId)
        : progress.filter((p) => p.itemId === item.id && p.status === 'done').map((p) => p.studentId),
    );
    const openedIds = new Set(progress.filter((p) => p.itemId === item.id).map((p) => p.studentId));
    const batchMap = new Map<string, string>();
    for (const s of itemShares) if (s.batchId) batchMap.set(s.batchId, s.batchName ?? 'Batch');
    rows.push({
      id: item.id,
      type: item.type,
      title: item.title,
      description: item.description,
      source: item.source,
      itemStatus: item.status,
      status: item.status === 'draft' ? 'draft' : itemShares.length ? 'shared' : 'notshared',
      difficulty: levelOf(item.difficulty),
      subjectId: item.subjectId,
      chapterId: item.chapterId,
      topicIds: item.topicIds,
      topicNames: item.topicIds.flatMap((id) => {
        const n = topicName.get(id);
        return n ? [n] : [];
      }),
      classId: item.classId,
      classTitle: item.classId ? (classTitle.get(item.classId) ?? null) : null,
      phase: item.phase,
      batches: [...batchMap].map(([id, name]) => ({ id, name })),
      audience: audienceIds.size,
      done: [...doneIds].filter((id) => audienceIds.has(id)).length,
      opened: [...openedIds].filter((id) => audienceIds.has(id)).length,
      count: item.type === 'quiz' ? (quizCount.get(item.id) ?? 0) : unitCount(item.body),
      averagePercent:
        item.type === 'quiz'
          ? averageBestPercent(
              attempts
                .filter((a) => a.itemId === item.id)
                .map((a) => ({ studentId: a.studentId, score: a.score, maxScore: a.maxScore, finished: true })),
            )
          : null,
      generation: item.generation,
      createdAt: item.createdAt,
      updatedAt: item.updatedAt,
    });
  }
  return rows;
}

// ---------------------------------------------------------------- item detail

export interface ShareDetail {
  id: string;
  audienceKind: 'batch' | 'student';
  label: string;
  batchId: string | null;
  studentId: string | null;
  opensAt: Date | null;
  dueAt: Date | null;
  message: string | null;
  createdAt: Date;
  students: { id: string; name: string; status: 'not_opened' | 'opened' | 'done' }[];
}

export interface ItemDetail {
  item: ContentItemRow;
  classTitle: string | null;
  topicNames: string[];
  shares: ShareDetail[];
  fileName: string | null;
}

export async function getItemDetail(ctx: TeacherContext, itemId: string, db: Db = getDb()): Promise<ItemDetail> {
  const item = await getOwnedItem(ctx, itemId, db);
  const shareRows = await db
    .select({
      id: contentShares.id,
      audienceKind: contentShares.audienceKind,
      batchId: contentShares.batchId,
      studentId: contentShares.studentId,
      opensAt: contentShares.opensAt,
      dueAt: contentShares.dueAt,
      message: contentShares.message,
      createdAt: contentShares.createdAt,
      batchName: batches.name,
      studentName: students.name,
    })
    .from(contentShares)
    .leftJoin(batches, eq(batches.id, contentShares.batchId))
    .leftJoin(students, eq(students.id, contentShares.studentId))
    .where(
      and(eq(contentShares.orgId, ctx.orgId), eq(contentShares.contentItemId, item.id), isNull(contentShares.revokedAt)),
    )
    .orderBy(desc(contentShares.createdAt));

  const progress = await db
    .select({ studentId: contentProgress.studentId, status: contentProgress.status })
    .from(contentProgress)
    .where(and(eq(contentProgress.orgId, ctx.orgId), eq(contentProgress.contentItemId, item.id)));
  const attempted =
    item.type === 'quiz'
      ? await db
          .select({ studentId: quizAttempts.studentId })
          .from(quizAttempts)
          .where(
            and(
              eq(quizAttempts.orgId, ctx.orgId),
              eq(quizAttempts.contentItemId, item.id),
              ne(quizAttempts.status, 'in_progress'),
            ),
          )
      : [];
  const doneSet = new Set(
    item.type === 'quiz'
      ? attempted.map((a) => a.studentId)
      : progress.filter((p) => p.status === 'done').map((p) => p.studentId),
  );
  const openedSet = new Set(progress.map((p) => p.studentId));

  const shares: ShareDetail[] = [];
  for (const s of shareRows) {
    const ids = await resolveAudience(ctx.orgId, [s], db);
    const people = ids.length
      ? await db
          .select({ id: students.id, name: students.name })
          .from(students)
          .where(and(eq(students.orgId, ctx.orgId), inArray(students.id, ids)))
          .orderBy(asc(students.name))
      : [];
    shares.push({
      id: s.id,
      audienceKind: s.audienceKind,
      label: s.audienceKind === 'batch' ? (s.batchName ?? 'Batch') : (s.studentName ?? 'Student'),
      batchId: s.batchId,
      studentId: s.studentId,
      opensAt: s.opensAt,
      dueAt: s.dueAt,
      message: s.message,
      createdAt: s.createdAt,
      students: people.map((p) => ({
        id: p.id,
        name: p.name,
        status: doneSet.has(p.id) ? 'done' : openedSet.has(p.id) ? 'opened' : 'not_opened',
      })),
    });
  }

  const [cls] = item.classId
    ? await db
        .select({ title: classes.title })
        .from(classes)
        .where(and(eq(classes.orgId, ctx.orgId), eq(classes.id, item.classId)))
        .limit(1)
    : [];
  const topicRows =
    item.topicIds.length && isEnabled(ctx, 'syllabus')
      ? await db
          .select({ id: topics.id, name: topics.name })
          .from(topics)
          .where(and(eq(topics.orgId, ctx.orgId), inArray(topics.id, item.topicIds)))
      : [];
  const [file] = item.fileId
    ? await db
        .select({ filename: files.filename })
        .from(files)
        .where(and(eq(files.orgId, ctx.orgId), eq(files.id, item.fileId)))
        .limit(1)
    : [];
  return {
    item,
    classTitle: cls?.title ?? null,
    topicNames: item.topicIds.flatMap((id) => topicRows.find((t) => t.id === id)?.name ?? []),
    shares,
    fileName: file?.filename ?? null,
  };
}

// ---------------------------------------------------------------- create / update / delete

function bodyDifficulty(type: ContentType, difficulty: string | null | undefined): DifficultyLevel | null {
  return CONTENT_TYPE_META[type].itemDifficulty ? levelOf(difficulty) : null;
}

export async function createItem(ctx: TeacherContext, raw: CreateItemInput, db: Db = getDb()): Promise<{ id: string }> {
  requireFeature(ctx, 'content_library');
  const input = createItemSchema.parse(raw);
  if (input.body.type === 'file' && !input.fileId) throw validation({ fileId: ['Upload a file first'] });
  await assertRefs(ctx, { ...input }, db);
  const type = input.body.type;
  const [row] = await db
    .insert(contentItems)
    .values({
      orgId: ctx.orgId,
      ownerId: ctx.userId,
      type,
      source: type === 'file' ? 'upload' : 'manual',
      status: input.status,
      title: input.title,
      description: input.description ?? null,
      classId: input.classId ?? null,
      subjectId: input.subjectId ?? null,
      chapterId: input.chapterId ?? null,
      folderId: input.folderId ?? null,
      topicIds: input.topicIds,
      difficulty: bodyDifficulty(type, input.difficulty),
      fileId: input.fileId ?? null,
      body: input.body,
    })
    .returning({ id: contentItems.id });
  if (!row) throw new Error('insert failed');
  await track(ctx, 'content_library.item_created', { type });
  return { id: row.id };
}

export async function updateItem(ctx: TeacherContext, raw: UpdateItemInput, db: Db = getDb()): Promise<{ id: string }> {
  const input = updateItemSchema.parse(raw);
  const item = await getOwnedItem(ctx, input.itemId, db);
  if (item.type === 'quiz' || input.body.type !== item.type) {
    throw validation({ body: ["This item's type can't be changed here"] });
  }
  await assertRefs(ctx, { ...input, fileId: input.fileId && input.fileId !== item.fileId ? input.fileId : null }, db);
  await db
    .update(contentItems)
    .set({
      status: input.status,
      title: input.title,
      description: input.description ?? null,
      classId: input.classId ?? null,
      subjectId: input.subjectId ?? null,
      chapterId: input.chapterId ?? null,
      folderId: input.folderId ?? null,
      topicIds: input.topicIds,
      difficulty: bodyDifficulty(item.type, input.difficulty),
      fileId: item.type === 'file' ? (input.fileId ?? item.fileId) : null,
      body: input.body,
      edited: true,
    })
    .where(and(eq(contentItems.orgId, ctx.orgId), eq(contentItems.id, item.id)));
  await track(ctx, 'content_library.item_updated', { type: item.type });
  return { id: item.id };
}

/** Archives items (they disappear for students; marks already given stay). */
export async function deleteItems(ctx: TeacherContext, itemIds: readonly string[]): Promise<{ deleted: number }> {
  return withTransaction(async (tx) => {
    let deleted = 0;
    for (const id of itemIds) {
      const item = await getOwnedItem(ctx, id, tx);
      await tx
        .update(contentItems)
        .set({ status: 'archived' })
        .where(and(eq(contentItems.orgId, ctx.orgId), eq(contentItems.id, item.id)));
      await tx
        .update(contentShares)
        .set({ revokedAt: new Date() })
        .where(
          and(eq(contentShares.orgId, ctx.orgId), eq(contentShares.contentItemId, item.id), isNull(contentShares.revokedAt)),
        );
      deleted += 1;
    }
    return { deleted };
  });
}

export async function moveItems(
  ctx: TeacherContext,
  input: { itemIds: readonly string[]; subjectId?: string | null; chapterId?: string | null; topicIds: string[] },
): Promise<{ moved: number }> {
  return withTransaction(async (tx) => {
    await assertRefs(ctx, input, tx);
    for (const id of input.itemIds) {
      const item = await getOwnedItem(ctx, id, tx);
      await tx
        .update(contentItems)
        .set({ subjectId: input.subjectId ?? null, chapterId: input.chapterId ?? null, topicIds: input.topicIds })
        .where(and(eq(contentItems.orgId, ctx.orgId), eq(contentItems.id, item.id)));
    }
    return { moved: input.itemIds.length };
  });
}

/** Copies an item (and a quiz's settings and questions) as a new draft. */
export async function duplicateItem(ctx: TeacherContext, itemId: string): Promise<{ id: string }> {
  return withTransaction(async (tx) => {
    const item = await getOwnedItem(ctx, itemId, tx);
    const [copy] = await tx
      .insert(contentItems)
      .values({
        orgId: item.orgId,
        ownerId: item.ownerId,
        type: item.type,
        source: item.source,
        status: 'draft',
        title: `${item.title} (copy)`.slice(0, 200),
        description: item.description,
        classId: item.classId,
        phase: item.phase,
        subjectId: item.subjectId,
        chapterId: item.chapterId,
        folderId: item.folderId,
        topicIds: item.topicIds,
        classTopicIds: item.classTopicIds,
        difficulty: item.difficulty,
        fileId: item.fileId,
        body: item.body,
        generation: item.generation ? { history: item.generation.history, weights: item.generation.weights } : null,
      })
      .returning({ id: contentItems.id });
    if (!copy) throw new Error('insert failed');
    if (item.type === 'quiz') {
      const [quiz] = await tx
        .select()
        .from(quizzes)
        .where(and(eq(quizzes.orgId, ctx.orgId), eq(quizzes.contentItemId, item.id)))
        .limit(1);
      if (quiz) {
        const { id: _qid, createdAt: _c, updatedAt: _u, closedAt: _cl, contentItemId: _ci, ...settings } = quiz;
        const [newQuiz] = await tx
          .insert(quizzes)
          .values({ ...settings, contentItemId: copy.id })
          .returning({ id: quizzes.id });
        const qs = await tx
          .select()
          .from(quizQuestions)
          .where(and(eq(quizQuestions.orgId, ctx.orgId), eq(quizQuestions.quizId, quiz.id)));
        if (newQuiz && qs.length) {
          await tx
            .insert(quizQuestions)
            .values(qs.map(({ id: _i, createdAt: _a, updatedAt: _b, ...q }) => ({ ...q, quizId: newQuiz.id })));
        }
      }
    }
    return { id: copy.id };
  });
}
