import 'server-only';
import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import {
  batches,
  batchSubjects,
  chapters,
  classBatches,
  classes,
  subjects,
  topics,
  users,
} from '@/db/schema';
import type { TeacherContext } from '@/lib/context';
import { ai, contentText, imagePart, pdfPart, registerAiFixture, type AiUserContent } from '@/lib/ai';
import { getDb, withTransaction, type Db } from '@/lib/db';
import { getEnv } from '@/lib/env';
import { forbidden, notFound, validation } from '@/lib/errors';
import { requireAiHelpers, requireFeature } from '@/lib/features';
import { errorForLog, logger } from '@/lib/logger';
import { createFileRecord, getFileRow, getObject, softDeleteFile } from '@/lib/storage';
import { track } from '@/lib/usage';
import { heuristicOutline, starterOutline } from '../lib/heuristic';
import { isSyllabusScanMime, MAX_SYLLABUS_SCAN_BYTES } from '../lib/extract-text';
import { diffOutline, planOutlineSave, type OutlineChapter, type OutlineDiff } from '../lib/outline';
import {
  aiOutlineSchema,
  createSubjectSchema,
  importUploadSchema,
  linkBatchesSchema,
  proposeImportSchema,
  saveOutlineSchema,
  updateSubjectSchema,
  type ImportUploadInput,
  type ProposeImportInput,
  type SaveOutlineInput,
} from '../schemas';

// ---------------------------------------------------------------- read

export interface SyllabusTopic {
  id: string;
  name: string;
  position: number;
}
export interface SyllabusChapter {
  id: string;
  name: string;
  position: number;
  topics: SyllabusTopic[];
}
export interface SyllabusSubject {
  id: string;
  name: string;
  description: string | null;
  ownerId: string;
  ownerName: string;
  canEdit: boolean;
  archived: boolean;
  batchIds: string[];
  chapters: SyllabusChapter[];
}

export interface SyllabusTree {
  subjects: SyllabusSubject[];
  batches: { id: string; name: string; color: string }[];
}

/** All subjects of the workspace (shared by its teachers) with live chapters and topics. */
export async function getSyllabusTree(
  ctx: TeacherContext,
  options: { includeArchived?: boolean } = {},
): Promise<SyllabusTree> {
  requireFeature(ctx, 'syllabus');
  const db = getDb();
  const [subjectRows, chapterRows, topicRows, links, batchRows] = await Promise.all([
    db
      .select({
        id: subjects.id,
        name: subjects.name,
        description: subjects.description,
        ownerId: subjects.ownerId,
        ownerName: users.name,
        position: subjects.position,
        archivedAt: subjects.archivedAt,
      })
      .from(subjects)
      .innerJoin(users, eq(users.id, subjects.ownerId))
      .where(and(eq(subjects.orgId, ctx.orgId), options.includeArchived ? undefined : isNull(subjects.archivedAt)))
      .orderBy(asc(subjects.position), asc(subjects.name)),
    db
      .select({ id: chapters.id, subjectId: chapters.subjectId, name: chapters.name, position: chapters.position })
      .from(chapters)
      .where(and(eq(chapters.orgId, ctx.orgId), isNull(chapters.archivedAt)))
      .orderBy(asc(chapters.position), asc(chapters.createdAt)),
    db
      .select({ id: topics.id, chapterId: topics.chapterId, name: topics.name, position: topics.position })
      .from(topics)
      .where(and(eq(topics.orgId, ctx.orgId), isNull(topics.archivedAt)))
      .orderBy(asc(topics.position), asc(topics.createdAt)),
    db.select().from(batchSubjects).where(eq(batchSubjects.orgId, ctx.orgId)),
    db
      .select({ id: batches.id, name: batches.name, color: batches.color })
      .from(batches)
      .where(and(eq(batches.orgId, ctx.orgId), isNull(batches.archivedAt)))
      .orderBy(asc(batches.name)),
  ]);
  // The teacher's own subjects first.
  const ordered = [...subjectRows].sort(
    (a, b) => Number(b.ownerId === ctx.userId) - Number(a.ownerId === ctx.userId),
  );
  return {
    batches: batchRows,
    subjects: ordered.map((s) => ({
      id: s.id,
      name: s.name,
      description: s.description,
      ownerId: s.ownerId,
      ownerName: s.ownerName,
      canEdit: s.ownerId === ctx.userId || ctx.isOrgAdmin,
      archived: s.archivedAt !== null,
      batchIds: links.filter((l) => l.subjectId === s.id).map((l) => l.batchId),
      chapters: chapterRows
        .filter((c) => c.subjectId === s.id)
        .map((c) => ({
          id: c.id,
          name: c.name,
          position: c.position,
          topics: topicRows
            .filter((t) => t.chapterId === c.id)
            .map((t) => ({ id: t.id, name: t.name, position: t.position })),
        })),
    })),
  };
}

/** Light tree for pickers (subjects → chapters → topics) plus which subjects each batch studies. */
export interface SyllabusPickerData {
  subjects: { id: string; name: string; chapters: { id: string; name: string; topics: { id: string; name: string }[] }[] }[];
  batchSubjects: Record<string, string[]>;
}

export async function getSyllabusPickerData(ctx: TeacherContext): Promise<SyllabusPickerData> {
  const tree = await getSyllabusTree(ctx);
  const batchSubjectsMap: Record<string, string[]> = {};
  for (const s of tree.subjects)
    for (const b of s.batchIds) (batchSubjectsMap[b] ??= []).push(s.id);
  return {
    subjects: tree.subjects.map((s) => ({
      id: s.id,
      name: s.name,
      chapters: s.chapters.map((c) => ({ id: c.id, name: c.name, topics: c.topics.map((t) => ({ id: t.id, name: t.name })) })),
    })),
    batchSubjects: batchSubjectsMap,
  };
}

// ---------------------------------------------------------------- write

async function loadEditableSubject(ctx: TeacherContext, subjectId: string, db: Db = getDb()) {
  requireFeature(ctx, 'syllabus');
  const [row] = await db
    .select()
    .from(subjects)
    .where(and(eq(subjects.id, subjectId), eq(subjects.orgId, ctx.orgId)))
    .limit(1);
  if (!row) throw notFound('Subject');
  if (row.ownerId !== ctx.userId && !ctx.isOrgAdmin)
    throw forbidden(`Only the subject's owner or a workspace admin can change it.`);
  return row;
}

async function assertBatches(ctx: TeacherContext, batchIds: readonly string[], db: Db) {
  if (!batchIds.length) return;
  const rows = await db
    .select({ id: batches.id })
    .from(batches)
    .where(and(eq(batches.orgId, ctx.orgId), inArray(batches.id, [...batchIds])));
  if (rows.length !== new Set(batchIds).size) throw validation({ batchIds: ['Pick batches from this workspace.'] });
}

async function assertUniqueSubjectName(ctx: TeacherContext, name: string, exceptId: string | null, db: Db) {
  const [dupe] = await db
    .select({ id: subjects.id })
    .from(subjects)
    .where(
      and(
        eq(subjects.orgId, ctx.orgId),
        isNull(subjects.archivedAt),
        sql`lower(${subjects.name}) = ${name.trim().toLowerCase()}`,
        exceptId ? sql`${subjects.id} <> ${exceptId}` : undefined,
      ),
    )
    .limit(1);
  if (dupe) throw validation({ name: ['A subject with this name already exists in this workspace.'] });
}

export async function createSubject(ctx: TeacherContext, raw: { name: string; description?: string; batchIds?: string[] }) {
  requireFeature(ctx, 'syllabus');
  const input = createSubjectSchema.parse(raw);
  const db = getDb();
  await assertUniqueSubjectName(ctx, input.name, null, db);
  await assertBatches(ctx, input.batchIds, db);
  const id = await withTransaction(async (tx) => {
    const [max] = await tx
      .select({ n: sql<number>`coalesce(max(${subjects.position}), -1)::int` })
      .from(subjects)
      .where(eq(subjects.orgId, ctx.orgId));
    const [row] = await tx
      .insert(subjects)
      .values({
        orgId: ctx.orgId,
        ownerId: ctx.userId,
        name: input.name,
        description: input.description || null,
        position: (max?.n ?? -1) + 1,
      })
      .returning({ id: subjects.id });
    if (!row) throw new Error('subject insert failed');
    if (input.batchIds.length)
      await tx.insert(batchSubjects).values(input.batchIds.map((batchId) => ({ batchId, subjectId: row.id, orgId: ctx.orgId })));
    return row.id;
  });
  await track(ctx, 'syllabus.subject_created');
  return { subjectId: id };
}

export async function updateSubject(ctx: TeacherContext, raw: { subjectId: string; name: string; description?: string }) {
  const input = updateSubjectSchema.parse(raw);
  const db = getDb();
  const row = await loadEditableSubject(ctx, input.subjectId, db);
  await assertUniqueSubjectName(ctx, input.name, row.id, db);
  await db
    .update(subjects)
    .set({ name: input.name, description: input.description || null })
    .where(and(eq(subjects.id, row.id), eq(subjects.orgId, ctx.orgId)));
  return { subjectId: row.id };
}

export async function setSubjectArchived(ctx: TeacherContext, subjectId: string, archived: boolean) {
  const db = getDb();
  const row = await loadEditableSubject(ctx, subjectId, db);
  if (!archived) await assertUniqueSubjectName(ctx, row.name, row.id, db);
  await db
    .update(subjects)
    .set({ archivedAt: archived ? new Date() : null })
    .where(and(eq(subjects.id, row.id), eq(subjects.orgId, ctx.orgId)));
  await track(ctx, archived ? 'syllabus.subject_archived' : 'syllabus.subject_restored');
  return { subjectId: row.id };
}

export async function linkSubjectBatches(ctx: TeacherContext, raw: { subjectId: string; batchIds: string[] }) {
  const input = linkBatchesSchema.parse(raw);
  const db = getDb();
  const row = await loadEditableSubject(ctx, input.subjectId, db);
  await assertBatches(ctx, input.batchIds, db);
  await withTransaction(async (tx) => {
    await tx.delete(batchSubjects).where(and(eq(batchSubjects.subjectId, row.id), eq(batchSubjects.orgId, ctx.orgId)));
    if (input.batchIds.length)
      await tx
        .insert(batchSubjects)
        .values([...new Set(input.batchIds)].map((batchId) => ({ batchId, subjectId: row.id, orgId: ctx.orgId })));
  });
  return { subjectId: row.id, batchIds: input.batchIds };
}

/** Current outline of a subject (live rows). */
async function outlineOf(subjectId: string, orgId: string, db: Db): Promise<OutlineChapter[]> {
  const [chapterRows, topicRows] = await Promise.all([
    db
      .select({ id: chapters.id, name: chapters.name })
      .from(chapters)
      .where(and(eq(chapters.subjectId, subjectId), eq(chapters.orgId, orgId), isNull(chapters.archivedAt)))
      .orderBy(asc(chapters.position), asc(chapters.createdAt)),
    db
      .select({ id: topics.id, chapterId: topics.chapterId, name: topics.name })
      .from(topics)
      .where(and(eq(topics.subjectId, subjectId), eq(topics.orgId, orgId), isNull(topics.archivedAt)))
      .orderBy(asc(topics.position), asc(topics.createdAt)),
  ]);
  return chapterRows.map((c) => ({
    id: c.id,
    name: c.name,
    topics: topicRows.filter((t) => t.chapterId === c.id).map((t) => ({ id: t.id, name: t.name })),
  }));
}

/**
 * Saves the edited outline of a subject in one transaction: renames, reorders (drag or arrows), adds, and archives
 * what was removed (archived rows stay linked to past classes and content). Topics may move between chapters.
 */
export async function saveOutline(ctx: TeacherContext, raw: SaveOutlineInput) {
  const input = saveOutlineSchema.parse(raw);
  const db = getDb();
  const subject = await loadEditableSubject(ctx, input.subjectId, db);
  const existing = await outlineOf(subject.id, ctx.orgId, db);
  const knownChapters = new Set(existing.flatMap((c) => (c.id ? [c.id] : [])));
  const knownTopics = new Set(existing.flatMap((c) => c.topics.flatMap((t) => (t.id ? [t.id] : []))));
  for (const c of input.chapters) {
    if (c.id && !knownChapters.has(c.id)) throw validation({ chapters: ['This outline changed somewhere else. Reload and try again.'] });
    for (const t of c.topics)
      if (t.id && !knownTopics.has(t.id)) throw validation({ chapters: ['This outline changed somewhere else. Reload and try again.'] });
  }
  const plan = planOutlineSave(existing, input.chapters);
  const now = new Date();
  await withTransaction(async (tx) => {
    for (const c of plan.chapters) {
      let chapterId = c.id;
      if (chapterId) {
        await tx.update(chapters).set({ name: c.name, position: c.position }).where(and(eq(chapters.id, chapterId), eq(chapters.orgId, ctx.orgId)));
      } else {
        const [row] = await tx
          .insert(chapters)
          .values({ orgId: ctx.orgId, subjectId: subject.id, name: c.name, position: c.position })
          .returning({ id: chapters.id });
        chapterId = row?.id;
      }
      if (!chapterId) throw new Error('chapter insert failed');
      for (const t of c.topics) {
        if (t.id)
          await tx
            .update(topics)
            .set({ name: t.name, position: t.position, chapterId })
            .where(and(eq(topics.id, t.id), eq(topics.orgId, ctx.orgId)));
        else
          await tx
            .insert(topics)
            .values({ orgId: ctx.orgId, subjectId: subject.id, chapterId, name: t.name, position: t.position });
      }
    }
    if (plan.archiveTopicIds.length)
      await tx.update(topics).set({ archivedAt: now }).where(and(inArray(topics.id, plan.archiveTopicIds), eq(topics.orgId, ctx.orgId)));
    if (plan.archiveChapterIds.length) {
      await tx.update(chapters).set({ archivedAt: now }).where(and(inArray(chapters.id, plan.archiveChapterIds), eq(chapters.orgId, ctx.orgId)));
      await tx
        .update(topics)
        .set({ archivedAt: now })
        .where(and(inArray(topics.chapterId, plan.archiveChapterIds), eq(topics.orgId, ctx.orgId), isNull(topics.archivedAt)));
    }
  });
  await track(ctx, 'syllabus.outline_saved', {
    chapters: plan.chapters.length,
    archived: plan.archiveChapterIds.length + plan.archiveTopicIds.length,
  });
  return { subjectId: subject.id, chapters: plan.chapters.length, archived: plan.archiveChapterIds.length + plan.archiveTopicIds.length };
}

// ---------------------------------------------------------------- AI import

export const SYLLABUS_IMPORT_TASK = 'syllabus.import_outline';

let devFixtureRegistered = false;
/** With the offline fake provider (dev, demos), answer like a model would by reading the text with rules. */
function ensureOfflineFixture() {
  const env = getEnv();
  if (devFixtureRegistered || env.ai.provider !== 'fake' || env.isTest) return;
  devFixtureRegistered = true;
  registerAiFixture(SYLLABUS_IMPORT_TASK, (req) => {
    const prompt = req.messages
      .map((m) => (typeof m.content === 'string' ? m.content : contentText(m.content)))
      .join('\n');
    const subject = /Subject: (.*)/.exec(prompt)?.[1]?.trim() || 'Subject';
    const text = prompt.split('<syllabus>')[1]?.split('</syllabus>')[0]?.trim() ?? '';
    return { object: text ? heuristicOutline(text, subject) : starterOutline(subject) };
  });
}

export interface ImportProposal {
  subjectId: string | null;
  subjectName: string;
  diff: OutlineDiff;
  model: string;
}

const SCAN_MAX_MB = Math.floor(MAX_SYLLABUS_SCAN_BYTES / (1024 * 1024));
const SCAN_TOO_LARGE = `Scans and photos can be up to ${SCAN_MAX_MB} MB. Split the file, or paste the text.`;
const SCAN_WRONG_TYPE = 'Upload a PDF or a photo (PNG, JPEG or WebP) of the syllabus.';

/**
 * A presigned upload for a scanned PDF or a photo of the syllabus (no text layer), which the AI then reads as an
 * image / PDF content part. Only PDFs and PNG/JPEG/WebP photos up to MAX_SYLLABUS_SCAN_BYTES.
 */
export async function requestImportUpload(ctx: TeacherContext, raw: ImportUploadInput) {
  requireFeature(ctx, 'syllabus');
  const input = importUploadSchema.parse(raw);
  const mimeType = input.mimeType.split(';')[0]?.trim().toLowerCase() ?? '';
  if (!isSyllabusScanMime(mimeType)) throw validation({ file: [SCAN_WRONG_TYPE] });
  if (input.sizeBytes > MAX_SYLLABUS_SCAN_BYTES) throw validation({ file: [SCAN_TOO_LARGE] });
  const created = await createFileRecord({
    orgId: ctx.orgId,
    ownerId: ctx.userId,
    filename: input.filename,
    mimeType,
    sizeBytes: input.sizeBytes,
    purpose: 'other',
    feature: 'syllabus',
  });
  return {
    fileId: created.file.id,
    uploadUrl: created.uploadUrl,
    method: created.uploadMethod,
    headers: created.uploadHeaders,
  };
}

async function readAll(body: ReadableStream<Uint8Array>, max: number): Promise<Uint8Array> {
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel();
      throw validation({ file: [SCAN_TOO_LARGE] });
    }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}

/** Loads the teacher's own uploaded scan as an AI content part (NOT_FOUND for anyone else's file). */
async function scanPart(ctx: TeacherContext, fileId: string) {
  const file = await getFileRow(fileId);
  if (!file || file.orgId !== ctx.orgId || file.ownerId !== ctx.userId || file.feature !== 'syllabus') {
    throw notFound('File');
  }
  if (file.status !== 'ready') throw validation({ file: ['The upload didn’t finish. Upload the file again.'] });
  const mime = file.mimeType;
  if (!isSyllabusScanMime(mime)) throw validation({ file: [SCAN_WRONG_TYPE] });
  if (file.sizeBytes > MAX_SYLLABUS_SCAN_BYTES) throw validation({ file: [SCAN_TOO_LARGE] });
  const object = await getObject(file.storageKey);
  const bytes = await readAll(object.body, MAX_SYLLABUS_SCAN_BYTES);
  return {
    file,
    kind: mime === 'application/pdf' ? ('scanned PDF' as const) : ('photo' as const),
    part: mime === 'application/pdf' ? pdfPart(file.filename, bytes) : imagePart(mime, bytes),
  };
}

/**
 * Reads pasted text (or a file's text, a scanned PDF / photo through multimodal AI, or just the subject name) into a
 * proposed outline and diffs it against the subject's current outline. Nothing is saved: the teacher reviews and
 * edits, then saves with `saveOutline`.
 */
export async function proposeSyllabusImport(ctx: TeacherContext, raw: ProposeImportInput): Promise<ImportProposal> {
  requireFeature(ctx, 'syllabus');
  requireAiHelpers(ctx);
  const input = proposeImportSchema.parse(raw);
  const db = getDb();
  const subject = input.subjectId ? await loadEditableSubject(ctx, input.subjectId, db) : null;
  const subjectName = subject?.name ?? input.subjectName ?? 'Subject';
  ensureOfflineFixture();
  const scan = input.source === 'file' && input.fileId ? await scanPart(ctx, input.fileId) : null;
  const fromText = input.source !== 'subject';
  const header = [`Subject: ${subjectName}`, input.notes ? `Exam, board or notes: ${input.notes}` : '']
    .filter(Boolean)
    .join('\n');
  const prompt: AiUserContent = scan
    ? [{ type: 'text', text: `${header}\nThe syllabus is in the attached ${scan.kind}. Read every page.` }, scan.part]
    : [header, fromText ? `<syllabus>\n${input.text}\n</syllabus>` : 'Draft a complete outline for this subject.'].join(
        '\n',
      );
  const result = await ai.generateObject({
    feature: 'syllabus',
    task: SYLLABUS_IMPORT_TASK,
    caller: ctx,
    schema: aiOutlineSchema,
    schemaName: 'syllabus_outline',
    temperature: 0.2,
    system:
      'You turn school and coaching syllabi into a clean outline of chapters (units) and topics, in teaching order. ' +
      'Use the names from the source; drop numbering, marks, hours and page numbers; merge duplicates; keep topic names short (2-8 words). ' +
      (fromText ? 'Only use what is in the syllabus text.' : 'Draft a typical outline for the subject and exam.'),
    prompt,
  });
  const existing = subject ? await outlineOf(subject.id, ctx.orgId, db) : [];
  const proposed: OutlineChapter[] = result.object.chapters.map((c) => ({ name: c.name, topics: c.topics.map((t) => ({ name: t })) }));
  const diff = diffOutline(existing, proposed);
  if (diff.chapters.length === 0)
    throw validation({ text: ["We couldn't find chapters or topics in that text. Try pasting the syllabus section only."] });
  await track(ctx, 'syllabus.import_proposed', { source: input.source, scan: !!scan, chapters: diff.chapters.length });
  if (scan) {
    // The scan was only needed for this read; don't keep the teacher's upload around.
    await softDeleteFile(scan.file.id).catch((error: unknown) =>
      logger.warn({ fileId: scan.file.id, ...errorForLog(error) }, 'syllabus: could not delete the import scan'),
    );
  }
  return { subjectId: subject?.id ?? null, subjectName: subject?.name ?? result.object.subjectName ?? subjectName, diff, model: result.model };
}

// ---------------------------------------------------------------- coverage

export type CoverageState = 'taught' | 'planned' | 'not_yet';

export interface BatchCoverage {
  batchId: string;
  subjects: {
    id: string;
    name: string;
    taught: number;
    total: number;
    chapters: { id: string; name: string; topics: { id: string; name: string; state: CoverageState; classId: string | null }[] }[];
  }[];
}

/**
 * Topic coverage for a batch, computed from classes: a topic is taught once a class of the batch that planned it has
 * happened (any status but scheduled/cancelled), planned when an upcoming class has it, otherwise not yet.
 */
export async function batchCoverage(ctx: TeacherContext, batchId: string): Promise<BatchCoverage> {
  requireFeature(ctx, 'syllabus');
  const db = getDb();
  const [batch] = await db.select({ id: batches.id }).from(batches).where(and(eq(batches.id, batchId), eq(batches.orgId, ctx.orgId))).limit(1);
  if (!batch) throw notFound('Batch');
  const tree = await getSyllabusTree(ctx);
  const linked = tree.subjects.filter((s) => s.batchIds.includes(batchId));
  const classRows = await db
    .select({ id: classes.id, status: classes.status, startsAt: classes.startsAt, topicIds: classes.plannedTopicIds })
    .from(classes)
    .innerJoin(classBatches, eq(classBatches.classId, classes.id))
    .where(and(eq(classes.orgId, ctx.orgId), eq(classBatches.batchId, batchId)))
    .orderBy(asc(classes.startsAt));
  const now = Date.now();
  const stateOf = new Map<string, { state: CoverageState; classId: string }>();
  for (const c of classRows) {
    if (c.status === 'cancelled') continue;
    const happened = c.status !== 'scheduled' || c.startsAt.getTime() < now;
    for (const t of c.topicIds) {
      const prev = stateOf.get(t);
      if (happened) {
        if (prev?.state !== 'taught') stateOf.set(t, { state: 'taught', classId: c.id });
      } else if (!prev) stateOf.set(t, { state: 'planned', classId: c.id });
    }
  }
  return {
    batchId,
    subjects: linked.map((s) => {
      const chs = s.chapters.map((c) => ({
        id: c.id,
        name: c.name,
        topics: c.topics.map((t) => {
          const st = stateOf.get(t.id);
          return { id: t.id, name: t.name, state: st?.state ?? ('not_yet' as const), classId: st?.classId ?? null };
        }),
      }));
      const all = chs.flatMap((c) => c.topics);
      return { id: s.id, name: s.name, taught: all.filter((t) => t.state === 'taught').length, total: all.length, chapters: chs };
    }),
  };
}

/** Planned topics of a class with their chapter, for the class page Topics tab. */
export async function classTopicOutline(orgId: string, classId: string) {
  const db = getDb();
  const [row] = await db
    .select({ chapterId: classes.chapterId, subjectId: classes.subjectId, planned: classes.plannedTopicIds })
    .from(classes)
    .where(and(eq(classes.id, classId), eq(classes.orgId, orgId)))
    .limit(1);
  if (!row) throw notFound('Class');
  if (!row.chapterId) return { chapter: null, subject: null, topics: [] as { id: string; name: string; planned: boolean }[] };
  const [[chapter], [subject], topicRows] = await Promise.all([
    db.select({ id: chapters.id, name: chapters.name }).from(chapters).where(eq(chapters.id, row.chapterId)).limit(1),
    row.subjectId
      ? db.select({ id: subjects.id, name: subjects.name }).from(subjects).where(eq(subjects.id, row.subjectId)).limit(1)
      : Promise.resolve([]),
    db
      .select({ id: topics.id, name: topics.name })
      .from(topics)
      .where(and(eq(topics.chapterId, row.chapterId), eq(topics.orgId, orgId), isNull(topics.archivedAt)))
      .orderBy(asc(topics.position)),
  ]);
  return {
    chapter: chapter ?? null,
    subject: subject ?? null,
    topics: topicRows.map((t) => ({ ...t, planned: row.planned.includes(t.id) })),
  };
}
