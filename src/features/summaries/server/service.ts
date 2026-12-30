import 'server-only';
import { and, asc, desc, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import {
  attendance,
  batches,
  classActionItems,
  classConcepts,
  classMoments,
  classQuestions,
  classSummaries,
  classSummaryVersions,
  classTopics,
  classes,
  enrollments,
  participants,
  students,
  users,
  type ClassSections,
  type ReviewMode,
  type RecordingSource,
} from '@/db/schema';
import {
  classBatchIds,
  currentRecording,
  getStudentRecordingData,
  isRecordingSharedWith,
  loadSegments,
  loadSpeakerLanes,
  loadStudentClass,
  loadTeacherClass,
  playbackFor,
  type ClassRow,
  type PlaybackSource,
  type SegmentView,
  type SpeakerLane,
} from '@/features/recording';
import { updateClass } from '@/features/scheduling';
import { getSyllabusPickerData, type SyllabusPickerData } from '@/features/syllabus';
import type { StudentContext, TeacherContext } from '@/lib/context';
import { getDb, inOrg, withTransaction } from '@/lib/db';
import { AppError, notFound } from '@/lib/errors';
import { isEnabled, requireFeature, studentFeaturesFor } from '@/lib/features/engine';
import { enqueue } from '@/lib/jobs';
import { notify } from '@/lib/notifications';
import { track } from '@/lib/usage';
import {
  ensureSummary,
  saveVersion,
  summaryOf,
  syllabusCandidates,
  topicsOf,
  type ClassTopicRow,
} from './data';
import { matchSyllabusTopic } from './heuristics';

// ---------------------------------------------------------------- views

export interface TopicView {
  id: string;
  title: string;
  startSec: number;
  endSec: number;
  summary: string | null;
  points: string[];
  examples: string[];
  signal: 'good' | 'mixed' | 'weak' | null;
  teacherNote: string | null;
  syllabusTopicId: string | null;
  syllabusTopicName: string | null;
  source: string;
  concepts: { term: string; definition: string }[];
}

export interface MomentView {
  id: string;
  atSec: number;
  title: string | null;
  text: string;
}

export interface QuestionMarker {
  id: string;
  atSec: number;
  text: string;
  author: string;
  answered: boolean;
}

function topicView(
  t: ClassTopicRow,
  names: Map<string, string>,
  concepts: { classTopicId: string | null; term: string; definition: string }[],
): TopicView {
  return {
    id: t.id,
    title: t.title,
    startSec: t.startSec,
    endSec: t.endSec,
    summary: t.summary,
    points: t.points,
    examples: t.examples,
    signal: t.signal,
    teacherNote: t.teacherNote,
    syllabusTopicId: names.size ? t.topicId : null,
    syllabusTopicName: t.topicId ? (names.get(t.topicId) ?? null) : null,
    source: t.source,
    concepts: concepts
      .filter((c) => c.classTopicId === t.id)
      .map((c) => ({ term: c.term, definition: c.definition })),
  };
}

/** `syllabusOn`: the viewer's side of `syllabus` (teacher's own, or the owner's student side) — names hidden when off. */
async function topicViews(cls: ClassRow, includedOnly: boolean, syllabusOn: boolean): Promise<TopicView[]> {
  const rows = (await topicsOf(cls.id)).filter((t) => !includedOnly || t.included);
  const candidates = syllabusOn ? await syllabusCandidates(cls) : [];
  const names = new Map(candidates.map((c) => [c.id, c.name]));
  const concepts = await getDb().select().from(classConcepts).where(eq(classConcepts.classId, cls.id));
  return rows.map((t) => topicView(t, names, concepts));
}

async function moments(classId: string): Promise<MomentView[]> {
  const rows = await getDb()
    .select()
    .from(classMoments)
    .where(and(eq(classMoments.classId, classId), eq(classMoments.kind, 'key')))
    .orderBy(asc(classMoments.atSeconds));
  return rows.map((m) => ({ id: m.id, atSec: m.atSeconds, title: m.title, text: m.text }));
}

/**
 * Action items of a class. `forStudentId` limits student to-dos to the ones for everyone (no student) or for that
 * student, so a to-do assigned to one student is never shown to the others.
 */
async function actionItems(classId: string, audience: 'teacher' | 'student' | 'all', forStudentId?: string) {
  const rows = await getDb()
    .select()
    .from(classActionItems)
    .where(
      and(
        eq(classActionItems.classId, classId),
        audience === 'all' ? undefined : eq(classActionItems.audience, audience),
        forStudentId === undefined
          ? undefined
          : or(isNull(classActionItems.studentId), eq(classActionItems.studentId, forStudentId)),
      ),
    )
    .orderBy(asc(classActionItems.position));
  return rows.map((r) => ({ id: r.id, audience: r.audience, text: r.text, done: !!r.doneAt }));
}

// ---------------------------------------------------------------- teacher: review + summary

/** What the teacher can share after a review (every switch has a value). */
export type ShareSections = Required<Omit<ClassSections, 'recordingShared'>>;

export interface ReviewCapture {
  durationSec: number;
  lines: number;
  speakers: { name: string; talkSec: number }[];
  silent: string[];
  questions: number;
  source: RecordingSource;
  filename: string | null;
  /** Attendance (AI) counts when the attendance feature is on. */
  attendance: { present: number; late: number; absent: number; excused: number } | null;
  planned: string[];
}

export interface TeacherSummaryData {
  cls: {
    id: string;
    title: string;
    status: ClassRow['status'];
    reviewMode: ReviewMode | null;
    notes: string;
    sections: ShareSections;
    contentTypes: string[];
    difficulty: string;
    batchIds: string[];
    meetingPlatform: string | null;
  };
  summary: {
    status: 'pending' | 'generating' | 'ready' | 'failed';
    tldr: string | null;
    followUps: string[];
    version: number;
    publishedAt: string | null;
    audienceBatchIds: string[];
    generatingSection: string | null;
    error: string | null;
    generatedAt: string | null;
    model: string | null;
  } | null;
  topics: TopicView[];
  syllabus: { id: string; name: string }[];
  plannedTopicIds: string[];
  moments: MomentView[];
  actionItems: { id: string; audience: 'teacher' | 'student'; text: string; done: boolean }[];
  versions: { id: string; version: number; reason: string; createdAt: string }[];
  batches: { id: string; name: string }[];
  recording: {
    segments: SegmentView[];
    playback: PlaybackSource;
    durationSec: number;
    source: RecordingSource;
    /** "Who talked when" lanes (teacher only). */
    lanes: SpeakerLane[];
  } | null;
  capture: ReviewCapture | null;
  questions: QuestionMarker[];
  features: { aiContent: boolean; difficulty: boolean; classQa: boolean; syllabus: boolean; studentPortal: boolean };
  /** Quick review step 1 "Who and what was this class?": the class's syllabus place (pickers only with syllabus on). */
  identity: {
    subjectId: string | null;
    chapterId: string | null;
    topicIds: string[];
    picker: SyllabusPickerData | null;
  };
}

export function sectionsOf(s: ClassSections | null): ShareSections {
  return {
    summary: s?.summary !== false,
    recording: s?.recording !== false,
    todos: s?.todos !== false,
    content: s?.content !== false,
    qa: s?.qa !== false,
  };
}

async function classQuestionMarkers(
  classId: string,
  onlyFor?: { studentId: string },
): Promise<QuestionMarker[]> {
  const rows = await getDb()
    .select({
      id: classQuestions.id,
      atSec: classQuestions.atSeconds,
      text: classQuestions.text,
      status: classQuestions.status,
      visible: classQuestions.visibleToClass,
      studentId: classQuestions.studentId,
      author: students.name,
    })
    .from(classQuestions)
    .leftJoin(students, eq(students.id, classQuestions.studentId))
    .where(eq(classQuestions.classId, classId))
    .orderBy(asc(classQuestions.atSeconds));
  return rows
    .filter((r) => r.atSec !== null)
    .filter((r) => !onlyFor || r.studentId === onlyFor.studentId || (r.visible && r.status !== 'open'))
    .map((r) => ({
      id: r.id,
      atSec: r.atSec ?? 0,
      text: r.text,
      author: r.author ?? 'Student',
      answered: r.status !== 'open',
    }));
}

export async function getTeacherSummary(ctx: TeacherContext, classId: string): Promise<TeacherSummaryData> {
  requireFeature(ctx, 'summaries');
  const cls = await loadTeacherClass(ctx, classId);
  const db = getDb();
  const summary = await summaryOf(cls.id);
  const rec = await currentRecording(cls.orgId, cls.id);
  const done = rec?.status === 'done';
  const [segments, playback, topics, syllabus, momentRows, items, versions, batchIds] = await Promise.all([
    done && rec ? loadSegments(rec.id) : Promise.resolve([]),
    done && rec ? playbackFor(rec) : Promise.resolve({ src: null, mimeType: null, downloadUrl: null }),
    topicViews(cls, false, isEnabled(ctx, 'syllabus')),
    isEnabled(ctx, 'syllabus') ? syllabusCandidates(cls) : Promise.resolve([]),
    moments(cls.id),
    actionItems(cls.id, 'all'),
    db
      .select()
      .from(classSummaryVersions)
      .where(eq(classSummaryVersions.classId, cls.id))
      .orderBy(desc(classSummaryVersions.version)),
    classBatchIds(cls.id),
  ]);
  const batchRows = batchIds.length
    ? await db
        .select({ id: batches.id, name: batches.name })
        .from(batches)
        .where(inArray(batches.id, batchIds))
    : [];
  let capture: ReviewCapture | null = null;
  if (done && rec) {
    const people = await db.select().from(participants).where(eq(participants.recordingId, rec.id));
    capture = {
      durationSec: rec.durationSec ?? 0,
      lines: segments.length,
      speakers: people
        .filter((p) => p.talkSec > 0)
        .sort((a, b) => b.talkSec - a.talkSec)
        .map((p) => ({ name: p.name ?? 'Guest', talkSec: p.talkSec })),
      silent: people.filter((p) => p.talkSec === 0 && !p.isHost).map((p) => p.name ?? 'Guest'),
      questions: segments.filter((s, i) => i > 0 && s.text.includes('?')).length,
      source: rec.source,
      filename: rec.sourceFilename,
      attendance: null,
      planned: syllabus.filter((t) => cls.plannedTopicIds.includes(t.id)).map((t) => t.name),
    };
    if (isEnabled(ctx, 'attendance')) {
      // Read-only peek at the attendance table (shared data) for "What we captured".
      const att = await db
        .select({ status: attendance.status })
        .from(attendance)
        .where(eq(attendance.classId, cls.id));
      if (att.length) {
        const c = { present: 0, late: 0, absent: 0, excused: 0 };
        for (const a of att) c[a.status] += 1;
        capture.attendance = c;
      }
    }
  }
  return {
    cls: {
      id: cls.id,
      title: cls.title,
      status: cls.status,
      reviewMode: cls.reviewMode,
      notes: cls.reviewSetup?.notes ?? '',
      sections: sectionsOf(cls.sections),
      contentTypes: cls.reviewSetup?.contentTypes ?? cls.autoContentTypes,
      difficulty: cls.reviewSetup?.difficulty ?? cls.difficulty ?? 'mixed',
      batchIds,
      meetingPlatform: cls.meetingPlatform,
    },
    summary: summary
      ? {
          status: summary.status,
          tldr: summary.tldr,
          followUps: summary.nextPrep,
          version: summary.version,
          publishedAt: summary.publishedAt?.toISOString() ?? null,
          audienceBatchIds: summary.audienceBatchIds,
          generatingSection: summary.generatingSection,
          error: summary.error,
          generatedAt: summary.generatedAt?.toISOString() ?? null,
          model: summary.model,
        }
      : null,
    topics,
    syllabus,
    plannedTopicIds: cls.plannedTopicIds,
    moments: momentRows,
    actionItems: items,
    versions: versions.map((v) => ({
      id: v.id,
      version: v.version,
      reason: v.reason,
      createdAt: v.createdAt.toISOString(),
    })),
    batches: batchRows,
    recording:
      done && rec
        ? { segments, playback, durationSec: rec.durationSec ?? 0, source: rec.source, lanes: await loadSpeakerLanes(rec.id) }
        : null,
    capture,
    questions: isEnabled(ctx, 'class_qa') ? await classQuestionMarkers(cls.id) : [],
    features: {
      aiContent: isEnabled(ctx, 'ai_content'),
      difficulty: isEnabled(ctx, 'difficulty'),
      classQa: isEnabled(ctx, 'class_qa'),
      syllabus: isEnabled(ctx, 'syllabus'),
      studentPortal: isEnabled(ctx, 'student_portal'),
    },
    identity: {
      subjectId: cls.subjectId,
      chapterId: cls.chapterId,
      topicIds: cls.plannedTopicIds,
      // Optional integration: summaries does not depend on syllabus.
      picker: isEnabled(ctx, 'syllabus') && cls.status === 'needs_review' ? await getSyllabusPickerData(ctx) : null,
    },
  };
}

/**
 * Quick review step 1: corrects the class's subject, chapter and planned topics through scheduling's public
 * `updateClass` (which validates them against the workspace's syllabus and keeps the other fields as they are).
 */
export async function updateClassIdentity(
  ctx: TeacherContext,
  input: { classId: string; subjectId: string | null; chapterId: string | null; topicIds: string[] },
) {
  requireFeature(ctx, 'summaries');
  requireFeature(ctx, 'syllabus');
  const cls = await loadTeacherClass(ctx, input.classId);
  if (cls.status !== 'needs_review') throw new AppError('CONFLICT', { message: 'This class has already been reviewed.' });
  await updateClass(ctx, {
    classId: cls.id,
    title: cls.title,
    description: cls.description ?? undefined,
    meetingUrl: cls.meetingUrl ?? undefined,
    aiContext: cls.aiContext ?? undefined,
    subjectId: input.subjectId,
    chapterId: input.chapterId,
    topicIds: input.topicIds,
  });
  return { ok: true };
}

export interface ReviewInput {
  classId: string;
  mode: ReviewMode;
  topics: {
    id?: string | undefined;
    title: string;
    startSec?: number | null | undefined;
    endSec?: number | null | undefined;
    syllabusTopicId?: string | null | undefined;
  }[];
  notes: string;
  sections: ShareSections;
  contentTypes: string[];
  difficulty: 'easy' | 'medium' | 'hard' | 'mixed';
}

/** Fills missing topic times: untimed topics are spread evenly over the recording, in order (prototype rule). */
export function fillTopicTimes<
  T extends { startSec?: number | null | undefined; endSec?: number | null | undefined },
>(items: readonly T[], durationSec: number): (T & { startSec: number; endSec: number })[] {
  const n = items.length;
  const dur = Math.max(60, durationSec);
  return items
    .map((t, i) => {
      let start = t.startSec ?? Math.round((dur * i) / n);
      let end = t.endSec ?? null;
      start = Math.max(0, Math.min(start, dur - 1));
      if (end === null || end <= start)
        end = Math.min(dur, Math.max(start + 60, Math.round((dur * (i + 1)) / n)));
      return { ...t, startSec: start, endSec: Math.min(dur, end) };
    })
    .sort((a, b) => a.startSec - b.startSec);
}

/** "Write summary and content": saves the quick review and queues `summaries.generate`. */
export async function submitReview(ctx: TeacherContext, input: ReviewInput) {
  requireFeature(ctx, 'summaries');
  const cls = await loadTeacherClass(ctx, input.classId);
  const rec = await currentRecording(cls.orgId, cls.id);
  if (!rec || rec.status !== 'done')
    throw new AppError('CONFLICT', { message: 'The recording is still being processed.' });
  const named = input.topics.filter((t) => t.title.trim());
  if (input.mode !== 'auto' && named.length === 0) {
    const msg =
      input.mode === 'manual' ? 'Tick or add at least one topic.' : 'Keep at least one topic with a name.';
    throw new AppError('VALIDATION', { message: msg, fieldErrors: { topics: [msg] } });
  }
  if (!Object.values(input.sections).some(Boolean)) {
    throw new AppError('VALIDATION', {
      message: 'Keep at least one section.',
      fieldErrors: { sections: ['Keep at least one section.'] },
    });
  }
  const canContent = isEnabled(ctx, 'ai_content') && input.sections.content;
  const contentTypes = canContent ? input.contentTypes : [];
  const submittedAt = new Date().toISOString();
  const candidates = await syllabusCandidates(cls);
  const validSyllabus = new Set(candidates.map((c) => c.id));
  const existing = await topicsOf(cls.id);
  await withTransaction(async (tx) => {
    await tx
      .update(classes)
      .set({
        reviewMode: input.mode,
        reviewSetup: {
          mode: input.mode,
          notes: input.notes.trim(),
          contentTypes,
          difficulty: input.difficulty,
          submittedAt,
        },
        sections: input.sections,
        autoContentTypes: contentTypes,
        difficulty: input.difficulty,
      })
      .where(and(eq(classes.id, cls.id), eq(classes.orgId, cls.orgId)));
    if (input.mode !== 'auto') {
      const timed = fillTopicTimes(named, rec.durationSec ?? cls.durationMin * 60);
      await tx.delete(classTopics).where(eq(classTopics.classId, cls.id));
      await tx.insert(classTopics).values(
        timed.map((t, i) => {
          const prior = t.id ? existing.find((e) => e.id === t.id) : undefined;
          const syllabusId =
            t.syllabusTopicId && validSyllabus.has(t.syllabusTopicId)
              ? t.syllabusTopicId
              : matchSyllabusTopic(t.title, candidates);
          return {
            orgId: cls.orgId,
            classId: cls.id,
            title: t.title.trim(),
            startSec: t.startSec,
            endSec: t.endSec,
            position: i,
            topicId: syllabusId,
            source: prior && prior.title === t.title.trim() ? prior.source : ('teacher' as const),
          };
        }),
      );
    }
    await tx
      .insert(classSummaries)
      .values({ orgId: cls.orgId, classId: cls.id })
      .onConflictDoNothing({ target: classSummaries.classId });
    await tx
      .update(classSummaries)
      .set({ status: 'generating', generatingSection: 'all', error: null })
      .where(eq(classSummaries.classId, cls.id));
  });
  await enqueue(
    'summaries.generate',
    { classId: cls.id, section: 'all', requestedBy: ctx.userId },
    { orgId: cls.orgId, teacherId: cls.teacherId, dedupeKey: `summaries.generate:${cls.id}:${submittedAt}` },
  );
  await track(ctx, 'summaries.review_submitted', { mode: input.mode, contentTypes: contentTypes.length });
  return { queued: true };
}

/** Regenerate one section (TL;DR or a topic) or everything. */
export async function regenerate(ctx: TeacherContext, input: { classId: string; section: string }) {
  requireFeature(ctx, 'summaries');
  const cls = await loadTeacherClass(ctx, input.classId);
  const summary = await summaryOf(cls.id);
  if (!summary || (summary.status !== 'ready' && summary.status !== 'failed')) {
    throw new AppError('CONFLICT', { message: 'The summary is being written. Try again in a moment.' });
  }
  if (
    input.section !== 'all' &&
    input.section !== 'tldr' &&
    !(await topicsOf(cls.id)).some((t) => t.id === input.section)
  )
    throw notFound('Topic');
  // Compare-and-set: two clicks (or two teachers) can't start two runs.
  const claimed = await getDb()
    .update(classSummaries)
    .set({ status: 'generating', generatingSection: input.section, error: null })
    .where(and(eq(classSummaries.classId, cls.id), inArray(classSummaries.status, ['ready', 'failed'])))
    .returning({ id: classSummaries.classId });
  if (!claimed.length)
    throw new AppError('CONFLICT', { message: 'The summary is being written. Try again in a moment.' });
  await enqueue(
    'summaries.generate',
    { classId: cls.id, section: input.section, requestedBy: ctx.userId },
    {
      orgId: cls.orgId,
      teacherId: cls.teacherId,
      dedupeKey: `summaries.generate:${cls.id}:${input.section}:${summary.version}:${Date.now()}`,
    },
  );
  await track(ctx, 'summaries.regenerated', {
    section: input.section === 'all' || input.section === 'tldr' ? input.section : 'topic',
  });
  return { queued: true };
}

async function versionBeforeEdit(cls: ClassRow, userId: string) {
  const [last] = await getDb()
    .select()
    .from(classSummaryVersions)
    .where(eq(classSummaryVersions.classId, cls.id))
    .orderBy(desc(classSummaryVersions.version))
    .limit(1);
  const summary = await summaryOf(cls.id);
  if (!summary?.tldr) return;
  // One "edited" version per editing session (15 minutes) instead of one per keystroke-save.
  if (
    last &&
    last.reason === 'edited' &&
    last.version === summary.version - 1 &&
    Date.now() - last.createdAt.getTime() < 15 * 60_000
  )
    return;
  await saveVersion(cls, 'edited', userId);
  await getDb()
    .update(classSummaries)
    .set({ version: sql`${classSummaries.version} + 1` })
    .where(eq(classSummaries.classId, cls.id));
}

export async function updateSummaryText(
  ctx: TeacherContext,
  input: { classId: string; tldr?: string | undefined; followUps?: string[] | undefined },
) {
  requireFeature(ctx, 'summaries');
  const cls = await loadTeacherClass(ctx, input.classId);
  const summary = await ensureSummary(cls);
  if (summary.status === 'generating')
    throw new AppError('CONFLICT', { message: 'The summary is being written. Try again in a moment.' });
  await versionBeforeEdit(cls, ctx.userId);
  await getDb()
    .update(classSummaries)
    .set({
      ...(input.tldr !== undefined ? { tldr: input.tldr.trim() } : {}),
      ...(input.followUps !== undefined
        ? { nextPrep: input.followUps.map((f) => f.trim()).filter(Boolean) }
        : {}),
      editedAt: new Date(),
    })
    .where(eq(classSummaries.classId, cls.id));
  return { ok: true };
}

export async function updateTopic(
  ctx: TeacherContext,
  input: {
    classId: string;
    topicId: string;
    title?: string | undefined;
    summary?: string | undefined;
    points?: string[] | undefined;
    examples?: string[] | undefined;
  },
) {
  requireFeature(ctx, 'summaries');
  const cls = await loadTeacherClass(ctx, input.classId);
  await versionBeforeEdit(cls, ctx.userId);
  const [row] = await getDb()
    .update(classTopics)
    .set({
      ...(input.title !== undefined ? { title: input.title.trim() } : {}),
      ...(input.summary !== undefined ? { summary: input.summary.trim() } : {}),
      ...(input.points !== undefined ? { points: input.points.map((p) => p.trim()).filter(Boolean) } : {}),
      ...(input.examples !== undefined
        ? { examples: input.examples.map((p) => p.trim()).filter(Boolean) }
        : {}),
    })
    .where(inOrg(classTopics, cls.orgId, eq(classTopics.id, input.topicId), eq(classTopics.classId, cls.id)))
    .returning({ id: classTopics.id });
  if (!row) throw notFound('Topic');
  await getDb()
    .update(classSummaries)
    .set({ editedAt: new Date() })
    .where(eq(classSummaries.classId, cls.id));
  return { ok: true };
}

/** Share the summary with students (all batches of the class, or some of them). */
export async function publishSummary(ctx: TeacherContext, input: { classId: string; batchIds: string[] }) {
  requireFeature(ctx, 'summaries');
  const cls = await loadTeacherClass(ctx, input.classId);
  const summary = await summaryOf(cls.id);
  if (!summary || summary.status !== 'ready')
    throw new AppError('CONFLICT', { message: 'Write the summary before sharing it.' });
  const classBatches = await classBatchIds(cls.id);
  const audience = input.batchIds.filter((b) => classBatches.includes(b));
  if (input.batchIds.length && audience.length === 0) {
    throw new AppError('VALIDATION', {
      message: 'Pick at least one batch of this class.',
      fieldErrors: { batchIds: ['Pick at least one batch of this class.'] },
    });
  }
  const all = audience.length === 0 || audience.length === classBatches.length;
  await getDb()
    .update(classSummaries)
    .set({ publishedAt: new Date(), audienceBatchIds: all ? [] : audience })
    .where(eq(classSummaries.classId, cls.id));
  const target = all ? classBatches : audience;
  const recipients = target.length
    ? await getDb()
        .selectDistinct({ userId: students.userId })
        .from(enrollments)
        .innerJoin(students, eq(students.id, enrollments.studentId))
        .where(
          and(
            inArray(enrollments.batchId, target),
            eq(enrollments.status, 'active'),
            isNull(students.archivedAt),
          ),
        )
    : [];
  await notify({
    feature: 'summaries',
    type: 'summaries.published',
    orgId: cls.orgId,
    teacherId: cls.teacherId,
    audience: 'student',
    userIds: recipients.map((r) => r.userId).filter((u): u is string => !!u),
    title: `New class summary: ${cls.title}`,
    body: summary.tldr ?? undefined,
    href: `/learn/classes/${cls.id}`,
    email: true,
  });
  await track(ctx, 'summaries.published', { batches: target.length });
  return { publishedTo: target.length };
}

export async function unpublishSummary(ctx: TeacherContext, classId: string) {
  requireFeature(ctx, 'summaries');
  const cls = await loadTeacherClass(ctx, classId);
  await getDb().update(classSummaries).set({ publishedAt: null }).where(eq(classSummaries.classId, cls.id));
  return { ok: true };
}

export async function getVersion(ctx: TeacherContext, input: { classId: string; versionId: string }) {
  requireFeature(ctx, 'summaries');
  const cls = await loadTeacherClass(ctx, input.classId);
  const [v] = await getDb()
    .select()
    .from(classSummaryVersions)
    .where(
      inOrg(
        classSummaryVersions,
        cls.orgId,
        eq(classSummaryVersions.id, input.versionId),
        eq(classSummaryVersions.classId, cls.id),
      ),
    )
    .limit(1);
  if (!v) throw notFound('Version');
  return { version: v.version, reason: v.reason, createdAt: v.createdAt.toISOString(), snapshot: v.snapshot };
}

/** Restores an older version (the current content becomes a version too). */
export async function restoreVersion(ctx: TeacherContext, input: { classId: string; versionId: string }) {
  const { snapshot } = await getVersion(ctx, input);
  const cls = await loadTeacherClass(ctx, input.classId);
  await withTransaction(async (tx) => {
    const summary = await summaryOf(cls.id, tx);
    await saveVersion(cls, 'restored', ctx.userId, tx);
    await tx.delete(classTopics).where(eq(classTopics.classId, cls.id));
    if (snapshot.topics.length) {
      await tx.insert(classTopics).values(
        snapshot.topics.map((t, i) => ({
          orgId: cls.orgId,
          classId: cls.id,
          title: t.title,
          startSec: t.startSec,
          endSec: t.endSec,
          summary: t.summary,
          points: t.points,
          examples: t.examples,
          signal: t.signal,
          teacherNote: t.teacherNote,
          topicId: t.topicId,
          position: i,
          source: 'teacher' as const,
        })),
      );
    }
    await tx.delete(classMoments).where(and(eq(classMoments.classId, cls.id), eq(classMoments.kind, 'key')));
    if (snapshot.moments.length) {
      await tx
        .insert(classMoments)
        .values(
          snapshot.moments.map((m) => ({
            orgId: cls.orgId,
            classId: cls.id,
            kind: 'key' as const,
            atSeconds: m.atSeconds,
            title: m.title,
            text: m.text,
            source: 'teacher' as const,
          })),
        );
    }
    await tx
      .update(classSummaries)
      .set({
        tldr: snapshot.tldr,
        nextPrep: snapshot.nextPrep,
        version: (summary?.version ?? 1) + 1,
        status: 'ready',
        editedAt: new Date(),
      })
      .where(eq(classSummaries.classId, cls.id));
  });
  return { ok: true };
}

/** Dashboard counter: classes waiting for the teacher's review. */
export async function classesToReview(ctx: { orgId: string; teacherId: string }) {
  const rows = await getDb()
    .select({ id: classes.id, title: classes.title, endedAt: classes.endedAt, startsAt: classes.startsAt })
    .from(classes)
    .where(
      and(
        eq(classes.orgId, ctx.orgId),
        eq(classes.teacherId, ctx.teacherId),
        eq(classes.status, 'needs_review'),
      ),
    )
    .orderBy(asc(classes.startsAt));
  return rows;
}

// ---------------------------------------------------------------- student

export interface StudentSummaryData {
  classId: string;
  title: string;
  status: 'not_shared' | 'ready';
  tldr: string | null;
  followUps: string[];
  topics: TopicView[];
  moments: MomentView[];
  todos: { id: string; text: string }[];
  recording: { segments: SegmentView[]; playback: PlaybackSource; durationSec: number } | null;
  questions: QuestionMarker[];
  canAsk: boolean;
  teacherFirstName: string;
}

/** A student sees a summary only once it is published to one of their batches and the class is ready. */
export async function getStudentSummary(ctx: StudentContext, classId: string): Promise<StudentSummaryData> {
  const { cls, studentId, batchIds } = await loadStudentClass(ctx, classId, 'summaries');
  const summary = await summaryOf(cls.id);
  const sections = sectionsOf(cls.sections);
  // While a published summary is regenerated (or after a failed regeneration) students keep the published version:
  // runs write their result in one transaction, so the stored content is always a complete version.
  const published =
    !!summary?.publishedAt &&
    (summary.status === 'ready' || (summary.status !== 'pending' && !!summary.tldr)) &&
    cls.status === 'ready' &&
    sections.summary &&
    (summary.audienceBatchIds.length === 0 || summary.audienceBatchIds.some((b) => batchIds.includes(b)));
  const [teacher] = await getDb()
    .select({ name: users.name })
    .from(users)
    .where(eq(users.id, cls.teacherId))
    .limit(1);
  const teacherName = teacher?.name ?? 'your teacher';
  const base = {
    classId: cls.id,
    title: cls.title,
    teacherFirstName: teacherName.split(' ')[0] ?? teacherName,
  };
  if (!published || !summary) {
    return {
      ...base,
      status: 'not_shared',
      tldr: null,
      followUps: [],
      topics: [],
      moments: [],
      todos: [],
      recording: null,
      questions: [],
      canAsk: false,
    };
  }
  const features = (await studentFeaturesFor({ teacherId: cls.teacherId, orgId: cls.orgId })).features;
  let recording: StudentSummaryData['recording'] = null;
  if (features.has('recording') && sections.recording && (await isRecordingSharedWith(cls, batchIds))) {
    const rec = await getStudentRecordingData(ctx, cls.id).catch(() => null);
    if (rec?.recording)
      recording = { segments: rec.segments, playback: rec.playback, durationSec: rec.recording.durationSec };
  }
  const canAsk = features.has('class_qa') && sections.qa;
  return {
    ...base,
    status: 'ready',
    tldr: summary.tldr,
    followUps: summary.nextPrep,
    topics: (await topicViews(cls, true, features.has('syllabus'))).map((t) => ({
      ...t,
      signal: null,
      teacherNote: null,
    })),
    moments: await moments(cls.id),
    todos: sections.todos
      ? (await actionItems(cls.id, 'student', studentId)).map((t) => ({ id: t.id, text: t.text }))
      : [],
    recording,
    questions: canAsk ? await classQuestionMarkers(cls.id, { studentId }) : [],
    canAsk,
  };
}
