import 'server-only';
import { and, asc, eq, inArray } from 'drizzle-orm';
import {
  classQuestionReplies,
  classQuestions,
  classSummaries,
  students,
  transcriptComments,
  transcriptSegments,
  users,
} from '@/db/schema';
import { currentRecording, loadStudentClass, loadTeacherClass, sectionsOf, type ClassRow } from '@/features/summaries';
import type { StudentContext, TeacherContext } from '@/lib/context';
import { getDb } from '@/lib/db';
import { AppError, forbidden, isAppError, notFound } from '@/lib/errors';
import { isFeatureEnabledFor, requireFeature } from '@/lib/features/engine';
import { notify } from '@/lib/notifications';
import { track } from '@/lib/usage';

/**
 * Per-line transcript comments (class_qa). Comments on one transcript line form a thread. Threads are **shared**, as
 * in the prototype ("comment on a line to start a thread students can reply to"): the teacher and every student who
 * can see the class's shared summary read and reply. Students can comment only once the summary is published to one
 * of their batches (class `ready`, Q&A and recording sections on); private questions stay in "Ask about 12:34".
 */

export interface CommentView {
  id: string;
  segmentId: string;
  atSec: number;
  body: string;
  author: string;
  byTeacher: boolean;
  mine: boolean;
  canDelete: boolean;
  createdAt: string;
}

/** Comments grouped by transcript line (`segmentId` → oldest first). */
export type CommentThreads = Record<string, CommentView[]>;

type Viewer = { userId: string; teacher: boolean };

async function loadComments(classId: string, viewer: Viewer): Promise<CommentView[]> {
  const rows = await getDb()
    .select({ c: transcriptComments, user: users.name, rostered: students.name })
    .from(transcriptComments)
    .leftJoin(users, eq(users.id, transcriptComments.authorId))
    .leftJoin(students, eq(students.id, transcriptComments.studentId))
    .where(eq(transcriptComments.classId, classId))
    .orderBy(asc(transcriptComments.atSec), asc(transcriptComments.createdAt));
  return rows.map(({ c, user, rostered }) => ({
    id: c.id,
    segmentId: c.segmentId,
    atSec: c.atSec,
    body: c.body,
    author: rostered ?? user ?? (c.authorRole === 'teacher' ? 'Teacher' : 'Student'),
    byTeacher: c.authorRole === 'teacher',
    mine: c.authorId === viewer.userId,
    canDelete: c.authorId === viewer.userId || viewer.teacher,
    createdAt: c.createdAt.toISOString(),
  }));
}

export function groupThreads(comments: readonly CommentView[]): CommentThreads {
  const out: CommentThreads = {};
  for (const c of comments) (out[c.segmentId] ??= []).push(c);
  return out;
}

/** True when the student may read and write comments: the summary is published to one of their batches. */
async function studentCanComment(cls: ClassRow, batchIds: readonly string[]): Promise<boolean> {
  const sections = sectionsOf(cls.sections);
  if (cls.status !== 'ready' || !sections.qa || !sections.recording || !sections.summary) return false;
  const [s] = await getDb()
    .select({ publishedAt: classSummaries.publishedAt, audience: classSummaries.audienceBatchIds })
    .from(classSummaries)
    .where(eq(classSummaries.classId, cls.id))
    .limit(1);
  if (!s?.publishedAt) return false;
  return s.audience.length === 0 || s.audience.some((b) => batchIds.includes(b));
}

// ---------------------------------------------------------------- reads

export async function threadsForTeacherClass(ctx: TeacherContext, classId: string): Promise<CommentThreads> {
  requireFeature(ctx, 'class_qa');
  const cls = await loadTeacherClass(ctx, classId);
  return groupThreads(await loadComments(cls.id, { userId: ctx.userId, teacher: true }));
}

/** Threads a student sees on a class; empty (not an error) until the summary is shared with them. */
export async function threadsForStudentClass(
  ctx: StudentContext,
  classId: string,
): Promise<{ canComment: boolean; threads: CommentThreads }> {
  const { cls, batchIds } = await loadStudentClass(ctx, classId, 'class_qa');
  if (!(await studentCanComment(cls, batchIds))) return { canComment: false, threads: {} };
  return { canComment: true, threads: groupThreads(await loadComments(cls.id, { userId: ctx.userId, teacher: false })) };
}

// ---------------------------------------------------------------- writes

async function lineOf(cls: ClassRow, segmentId: string) {
  const rec = await currentRecording(cls.orgId, cls.id);
  const [seg] = rec
    ? await getDb()
        .select()
        .from(transcriptSegments)
        .where(and(eq(transcriptSegments.id, segmentId), eq(transcriptSegments.recordingId, rec.id), eq(transcriptSegments.classId, cls.id)))
        .limit(1)
    : [];
  if (!seg) throw notFound('Transcript line');
  return seg;
}

/** Earlier authors of the thread (to notify them about a reply), without `except`. */
async function threadAuthors(classId: string, segmentId: string, except: string) {
  const rows = await getDb()
    .selectDistinct({ authorId: transcriptComments.authorId, role: transcriptComments.authorRole })
    .from(transcriptComments)
    .where(and(eq(transcriptComments.classId, classId), eq(transcriptComments.segmentId, segmentId)));
  return rows.filter((r): r is { authorId: string; role: 'teacher' | 'student' } => !!r.authorId && r.authorId !== except);
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

export async function addTeacherComment(ctx: TeacherContext, input: { classId: string; segmentId: string; body: string }) {
  requireFeature(ctx, 'class_qa');
  const cls = await loadTeacherClass(ctx, input.classId);
  const seg = await lineOf(cls, input.segmentId);
  const [row] = await getDb()
    .insert(transcriptComments)
    .values({ orgId: cls.orgId, classId: cls.id, segmentId: seg.id, atSec: seg.startSec, authorId: ctx.userId, authorRole: 'teacher', body: input.body.trim() })
    .returning();
  if (!row) throw new AppError('INTERNAL');
  const students = (await threadAuthors(cls.id, seg.id, ctx.userId)).filter((a) => a.role === 'student').map((a) => a.authorId);
  if (students.length) {
    await notify({
      feature: 'class_qa',
      type: 'class_qa.comment_reply',
      orgId: cls.orgId,
      teacherId: cls.teacherId,
      audience: 'student',
      userIds: students,
      title: `${ctx.viewer.name.split(' ')[0]} replied on "${cls.title}"`,
      body: clip(input.body, 200),
      href: `/learn/classes/${cls.id}?tab=summary&t=${Math.floor(seg.startSec)}`,
    });
  }
  await track(ctx, 'class_qa.commented', { classId: cls.id, role: 'teacher' });
  return { id: row.id };
}

export async function addStudentComment(ctx: StudentContext, input: { classId: string; segmentId: string; body: string }) {
  const { cls, studentId, batchIds } = await loadStudentClass(ctx, input.classId, 'class_qa');
  if (!(await studentCanComment(cls, batchIds))) {
    throw new AppError('CONFLICT', { message: 'Comments open once your teacher shares this class.' });
  }
  const seg = await lineOf(cls, input.segmentId);
  const [row] = await getDb()
    .insert(transcriptComments)
    .values({ orgId: cls.orgId, classId: cls.id, segmentId: seg.id, atSec: seg.startSec, authorId: ctx.userId, authorRole: 'student', studentId, body: input.body.trim() })
    .returning();
  if (!row) throw new AppError('INTERNAL');
  const first = ctx.viewer.name.split(' ')[0] ?? ctx.viewer.name;
  await notify({
    feature: 'class_qa',
    type: 'class_qa.commented',
    orgId: cls.orgId,
    teacherId: cls.teacherId,
    audience: 'teacher',
    userIds: [cls.teacherId],
    title: `${first} commented on "${cls.title}"`,
    body: clip(input.body, 200),
    href: `/teach/classes/${cls.id}?tab=summary&t=${Math.floor(seg.startSec)}`,
  });
  const others = (await threadAuthors(cls.id, seg.id, ctx.userId)).filter((a) => a.role === 'student').map((a) => a.authorId);
  if (others.length) {
    await notify({
      feature: 'class_qa',
      type: 'class_qa.comment_reply',
      orgId: cls.orgId,
      teacherId: cls.teacherId,
      audience: 'student',
      userIds: others,
      title: `${first} replied on "${cls.title}"`,
      body: clip(input.body, 200),
      href: `/learn/classes/${cls.id}?tab=summary&t=${Math.floor(seg.startSec)}`,
    });
  }
  await track(ctx, 'class_qa.commented', { classId: cls.id, role: 'student' }, { orgId: cls.orgId, teacherId: cls.teacherId });
  return { id: row.id };
}

/** Authors delete their own comments; the class's teachers delete any (moderation). */
export async function deleteComment(ctx: TeacherContext | StudentContext, commentId: string) {
  const [row] = await getDb().select().from(transcriptComments).where(eq(transcriptComments.id, commentId)).limit(1);
  if (!row) throw notFound('Comment');
  if (ctx.kind === 'teacher') {
    if (row.orgId !== ctx.orgId) throw notFound('Comment');
    requireFeature(ctx, 'class_qa');
    await loadTeacherClass(ctx, row.classId);
  } else {
    await loadStudentClass(ctx, row.classId, 'class_qa');
    if (row.authorId !== ctx.userId) throw forbidden('You can only delete your own comments.');
  }
  await getDb().delete(transcriptComments).where(eq(transcriptComments.id, row.id));
  return { ok: true };
}

// ---------------------------------------------------------------- class chat cards (messaging integration)

export interface ChatQuestionCard {
  kind: 'question';
  id: string;
  lastAt: string;
  createdAt: string;
  author: string;
  mine: boolean;
  text: string;
  atSec: number | null;
  status: 'open' | 'answered' | 'resolved';
  isPublic: boolean;
  replies: { id: string; author: string; byTeacher: boolean; body: string; createdAt: string }[];
  href: string;
}

export interface ChatCommentsCard {
  kind: 'comments';
  /** The transcript line (segment) id. */
  id: string;
  lastAt: string;
  atSec: number;
  line: { speaker: string; text: string };
  comments: CommentView[];
  href: string;
}

export type ClassChatCard = ChatQuestionCard | ChatCommentsCard;

/**
 * Cards shown inside a class chat (messaging): the class's questions and transcript comment threads, oldest
 * activity first. Empty unless `class_qa` is on for the class's teacher (student side for students). Students see
 * their own questions plus answered public ones, and comment threads only once the summary is shared with them.
 */
export async function classChatCards(ctx: TeacherContext | StudentContext, classId: string): Promise<ClassChatCard[]> {
  const db = getDb();
  let cls: ClassRow;
  let studentId: string | null = null;
  let canSeeComments = true;
  try {
    if (ctx.kind === 'teacher') {
      if (!ctx.features.has('class_qa')) return [];
      cls = await loadTeacherClass(ctx, classId);
      if (!(await isFeatureEnabledFor({ teacherId: cls.teacherId, orgId: cls.orgId }, 'class_qa'))) return [];
    } else {
      const loaded = await loadStudentClass(ctx, classId, 'class_qa');
      cls = loaded.cls;
      studentId = loaded.studentId;
      canSeeComments = await studentCanComment(cls, loaded.batchIds);
    }
  } catch (error) {
    if (isAppError(error) && (error.code === 'FEATURE_DISABLED' || error.code === 'NOT_FOUND')) return [];
    throw error;
  }
  const base = ctx.kind === 'teacher' ? '/teach' : '/learn';
  const href = (t: number | null) => `${base}/classes/${cls.id}?tab=summary${t !== null ? `&t=${Math.floor(t)}` : ''}`;

  const qRows = await db
    .select({ q: classQuestions, author: students.name })
    .from(classQuestions)
    .leftJoin(students, eq(students.id, classQuestions.studentId))
    .where(and(eq(classQuestions.orgId, cls.orgId), eq(classQuestions.classId, cls.id)));
  const visibleQs = qRows.filter((r) => !studentId || r.q.studentId === studentId || (r.q.visibleToClass && r.q.status !== 'open'));
  const replies = visibleQs.length
    ? await db
        .select({ r: classQuestionReplies, author: users.name })
        .from(classQuestionReplies)
        .leftJoin(users, eq(users.id, classQuestionReplies.authorId))
        .where(inArray(classQuestionReplies.questionId, visibleQs.map((r) => r.q.id)))
        .orderBy(asc(classQuestionReplies.createdAt))
    : [];
  const cards: ClassChatCard[] = visibleQs.map(({ q, author }) => {
    const rs = replies.filter((x) => x.r.questionId === q.id);
    const last = rs.at(-1)?.r.createdAt ?? q.createdAt;
    return {
      kind: 'question',
      id: q.id,
      lastAt: last.toISOString(),
      createdAt: q.createdAt.toISOString(),
      author: author ?? 'Student',
      mine: q.authorId === ctx.userId,
      text: q.text,
      atSec: q.atSeconds,
      status: q.status,
      isPublic: q.visibleToClass,
      replies: rs.map((x) => ({
        id: x.r.id,
        author: x.author ?? 'Teacher',
        byTeacher: x.r.authorId === cls.teacherId || x.r.authorId !== q.authorId,
        body: x.r.body,
        createdAt: x.r.createdAt.toISOString(),
      })),
      href: href(q.atSeconds),
    };
  });

  if (canSeeComments) {
    const comments = await loadComments(cls.id, { userId: ctx.userId, teacher: ctx.kind === 'teacher' });
    const threads = groupThreads(comments);
    const segIds = Object.keys(threads);
    const lines = segIds.length
      ? await db
          .select({ id: transcriptSegments.id, speaker: transcriptSegments.speakerName, text: transcriptSegments.text })
          .from(transcriptSegments)
          .where(inArray(transcriptSegments.id, segIds))
      : [];
    for (const [segmentId, list] of Object.entries(threads)) {
      const first = list[0];
      const line = lines.find((l) => l.id === segmentId);
      if (!first) continue;
      cards.push({
        kind: 'comments',
        id: segmentId,
        lastAt: list.at(-1)?.createdAt ?? first.createdAt,
        atSec: first.atSec,
        line: { speaker: line?.speaker ?? 'Speaker', text: line?.text ?? '' },
        comments: list,
        href: href(first.atSec),
      });
    }
  }
  return cards.sort((a, b) => a.lastAt.localeCompare(b.lastAt));
}
