import 'server-only';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import {
  classQuestionReplies,
  classQuestions,
  classes,
  students,
  transcriptSegments,
  users,
} from '@/db/schema';
import { loadStudentClass, loadTeacherClass, sectionsOf } from '@/features/summaries';
import { ai, registerAiFixture } from '@/lib/ai';
import type { StudentContext, TeacherContext } from '@/lib/context';
import { getDb, inOrg } from '@/lib/db';
import { getEnv } from '@/lib/env';
import { AppError, notFound } from '@/lib/errors';
import { requireFeature, studentFeaturesFor } from '@/lib/features/engine';
import { notify } from '@/lib/notifications';
import { track } from '@/lib/usage';

export interface QuestionView {
  id: string;
  classId: string;
  classTitle: string;
  atSec: number | null;
  text: string;
  status: 'open' | 'answered' | 'resolved';
  isPublic: boolean;
  createdAt: string;
  author: string;
  mine: boolean;
  aiSuggestion: string | null;
  replies: { id: string; body: string; author: string; byTeacher: boolean; createdAt: string }[];
}

type QuestionRow = typeof classQuestions.$inferSelect;

async function hydrate(rows: QuestionRow[], viewer: { userId: string; teacherIds: Set<string> }): Promise<QuestionView[]> {
  if (rows.length === 0) return [];
  const db = getDb();
  const ids = rows.map((r) => r.id);
  const replies = await db
    .select({ id: classQuestionReplies.id, questionId: classQuestionReplies.questionId, body: classQuestionReplies.body, authorId: classQuestionReplies.authorId, createdAt: classQuestionReplies.createdAt, author: users.name })
    .from(classQuestionReplies)
    .leftJoin(users, eq(users.id, classQuestionReplies.authorId))
    .where(inArray(classQuestionReplies.questionId, ids))
    .orderBy(asc(classQuestionReplies.createdAt));
  const classIds = [...new Set(rows.map((r) => r.classId))];
  const classRows = await db.select({ id: classes.id, title: classes.title, teacherId: classes.teacherId }).from(classes).where(inArray(classes.id, classIds));
  const studentIds = rows.map((r) => r.studentId).filter((s): s is string => !!s);
  const names = studentIds.length ? await db.select({ id: students.id, name: students.name }).from(students).where(inArray(students.id, studentIds)) : [];
  return rows.map((r) => {
    const cls = classRows.find((c) => c.id === r.classId);
    return {
      id: r.id,
      classId: r.classId,
      classTitle: cls?.title ?? 'Class',
      atSec: r.atSeconds,
      text: r.text,
      status: r.status,
      isPublic: r.visibleToClass,
      createdAt: r.createdAt.toISOString(),
      author: names.find((n) => n.id === r.studentId)?.name ?? 'Student',
      mine: r.authorId === viewer.userId,
      aiSuggestion: viewer.teacherIds.has(cls?.teacherId ?? '') ? r.aiSuggestion : null,
      replies: replies
        .filter((x) => x.questionId === r.id)
        .map((x) => ({ id: x.id, body: x.body, author: x.author ?? 'Teacher', byTeacher: x.authorId === cls?.teacherId, createdAt: x.createdAt.toISOString() })),
    };
  });
}

// ---------------------------------------------------------------- student

/** A student asks about a moment of a shared class. Private to the teacher until they make it public. */
export async function askQuestion(ctx: StudentContext, input: { classId: string; atSec: number | null; text: string; classTopicId?: string | null | undefined }) {
  const { cls, studentId } = await loadStudentClass(ctx, input.classId, 'class_qa');
  if (cls.status !== 'ready' || !sectionsOf(cls.sections).qa) {
    throw new AppError('CONFLICT', { message: 'Questions open once your teacher shares this class.' });
  }
  const [q] = await getDb()
    .insert(classQuestions)
    .values({
      orgId: cls.orgId,
      classId: cls.id,
      studentId,
      authorId: ctx.userId,
      atSeconds: input.atSec,
      text: input.text.trim(),
      visibleToClass: false,
      classTopicId: input.classTopicId ?? null,
    })
    .returning();
  if (!q) throw new AppError('INTERNAL');
  await notify({
    feature: 'class_qa',
    type: 'class_qa.asked',
    orgId: cls.orgId,
    teacherId: cls.teacherId,
    audience: 'teacher',
    userIds: [cls.teacherId],
    title: `${ctx.viewer.name.split(' ')[0]} asked about "${cls.title}"`,
    body: input.text.slice(0, 200),
    href: `/teach/questions?q=${q.id}`,
  });
  await track(ctx, 'class_qa.question_asked', { classId: cls.id }, { orgId: cls.orgId, teacherId: cls.teacherId });
  return { id: q.id };
}

/** Questions a student can see on a class: their own, plus answered questions the teacher made public. */
export async function questionsForStudentClass(ctx: StudentContext, classId: string) {
  const { cls, studentId } = await loadStudentClass(ctx, classId, 'class_qa');
  const rows = await getDb()
    .select()
    .from(classQuestions)
    .where(eq(classQuestions.classId, cls.id))
    .orderBy(asc(classQuestions.atSeconds), asc(classQuestions.createdAt));
  const visible = rows.filter((r) => r.studentId === studentId || (r.visibleToClass && r.status !== 'open'));
  return { cls, questions: await hydrate(visible, { userId: ctx.userId, teacherIds: new Set() }) };
}

/** All of the student's own questions (/learn/questions). */
export async function myQuestions(ctx: StudentContext) {
  if (!ctx.studentIds.length) return [];
  const rows = await getDb()
    .select({ q: classQuestions, teacherId: classes.teacherId, orgId: classes.orgId })
    .from(classQuestions)
    .innerJoin(classes, eq(classes.id, classQuestions.classId))
    .where(inArray(classQuestions.studentId, ctx.studentIds))
    .orderBy(desc(classQuestions.createdAt))
    .limit(200);
  const allowed = new Map<string, boolean>();
  const keep: QuestionRow[] = [];
  for (const r of rows) {
    const key = `${r.teacherId}:${r.orgId}`;
    if (!allowed.has(key)) allowed.set(key, (await studentFeaturesFor({ teacherId: r.teacherId, orgId: r.orgId })).features.has('class_qa'));
    if (allowed.get(key)) keep.push(r.q);
  }
  return hydrate(keep, { userId: ctx.userId, teacherIds: new Set() });
}

// ---------------------------------------------------------------- teacher

async function loadQuestionForTeacher(ctx: TeacherContext, questionId: string) {
  const [q] = await getDb().select().from(classQuestions).where(inOrg(classQuestions, ctx.orgId, eq(classQuestions.id, questionId))).limit(1);
  if (!q) throw notFound('Question');
  const cls = await loadTeacherClass(ctx, q.classId);
  return { q, cls };
}

export async function questionsForTeacherClass(ctx: TeacherContext, classId: string) {
  requireFeature(ctx, 'class_qa');
  const cls = await loadTeacherClass(ctx, classId);
  const rows = await getDb()
    .select()
    .from(classQuestions)
    .where(inOrg(classQuestions, ctx.orgId, eq(classQuestions.classId, cls.id)))
    .orderBy(asc(classQuestions.atSeconds), asc(classQuestions.createdAt));
  return { cls, questions: await hydrate(rows, { userId: ctx.userId, teacherIds: new Set([cls.teacherId, ctx.userId]) }) };
}

/** The "Questions" inbox: questions on the teacher's classes in the active workspace. */
export async function questionInbox(ctx: TeacherContext, filter: 'open' | 'answered' | 'all' = 'open') {
  requireFeature(ctx, 'class_qa');
  const rows = await getDb()
    .select({ q: classQuestions })
    .from(classQuestions)
    .innerJoin(classes, eq(classes.id, classQuestions.classId))
    .where(
      and(
        eq(classQuestions.orgId, ctx.orgId),
        eq(classes.teacherId, ctx.userId),
        filter === 'open' ? eq(classQuestions.status, 'open') : filter === 'answered' ? inArray(classQuestions.status, ['answered', 'resolved']) : undefined,
      ),
    )
    .orderBy(filter === 'open' ? asc(classQuestions.createdAt) : desc(classQuestions.createdAt))
    .limit(200);
  return hydrate(
    rows.map((r) => r.q),
    { userId: ctx.userId, teacherIds: new Set([ctx.userId]) },
  );
}

/** Counter for the dashboard ("Waiting for your reply"). */
export async function openQuestionCount(input: { orgId: string; teacherId: string }) {
  const rows = await getDb()
    .select({ id: classQuestions.id, text: classQuestions.text, createdAt: classQuestions.createdAt, classTitle: classes.title, classId: classes.id })
    .from(classQuestions)
    .innerJoin(classes, eq(classes.id, classQuestions.classId))
    .where(and(eq(classQuestions.orgId, input.orgId), eq(classes.teacherId, input.teacherId), eq(classQuestions.status, 'open')))
    .orderBy(asc(classQuestions.createdAt));
  return rows;
}

export async function answerQuestion(ctx: TeacherContext, input: { questionId: string; body: string; makePublic: boolean }) {
  requireFeature(ctx, 'class_qa');
  const { q, cls } = await loadQuestionForTeacher(ctx, input.questionId);
  const db = getDb();
  await db.insert(classQuestionReplies).values({ orgId: cls.orgId, questionId: q.id, authorId: ctx.userId, body: input.body.trim(), accepted: true });
  await db
    .update(classQuestions)
    .set({ status: 'answered', answeredAt: new Date(), visibleToClass: input.makePublic })
    .where(eq(classQuestions.id, q.id));
  if (q.authorId) {
    await notify({
      feature: 'class_qa',
      type: 'class_qa.answered',
      orgId: cls.orgId,
      teacherId: cls.teacherId,
      audience: 'student',
      userIds: [q.authorId],
      title: `${ctx.viewer.name.split(' ')[0]} answered your question`,
      body: input.body.slice(0, 200),
      href: `/learn/classes/${cls.id}`,
      email: true,
    });
  }
  await track(ctx, 'class_qa.answered', { public: input.makePublic });
  return { ok: true };
}

export async function setQuestionVisibility(ctx: TeacherContext, input: { questionId: string; isPublic: boolean }) {
  requireFeature(ctx, 'class_qa');
  const { q } = await loadQuestionForTeacher(ctx, input.questionId);
  await getDb().update(classQuestions).set({ visibleToClass: input.isPublic }).where(eq(classQuestions.id, q.id));
  return { ok: true };
}

export async function resolveQuestion(ctx: TeacherContext, questionId: string) {
  requireFeature(ctx, 'class_qa');
  const { q } = await loadQuestionForTeacher(ctx, questionId);
  await getDb().update(classQuestions).set({ status: 'resolved', resolvedAt: new Date() }).where(eq(classQuestions.id, q.id));
  return { ok: true };
}

/** AI suggested answer from the transcript around the moment (the teacher edits it before sending). */
export async function suggestAnswer(ctx: TeacherContext, questionId: string) {
  requireFeature(ctx, 'class_qa');
  const { q, cls } = await loadQuestionForTeacher(ctx, questionId);
  const at = q.atSeconds ?? 0;
  const lines = await getDb()
    .select({ startSec: transcriptSegments.startSec, speaker: transcriptSegments.speakerName, text: transcriptSegments.text })
    .from(transcriptSegments)
    .where(eq(transcriptSegments.classId, cls.id))
    .orderBy(asc(transcriptSegments.startSec));
  const near = lines.filter((l) => q.atSeconds === null || (l.startSec >= at - 120 && l.startSec <= at + 90));
  const context = (near.length ? near : lines.slice(0, 40)).map((l) => `[${Math.round(l.startSec)}s] ${l.speaker ?? 'Speaker'}: ${l.text}`).join('\n');
  if (getEnv().ai.provider === 'fake' && process.env.NODE_ENV !== 'test') {
    const teach = near.filter((l) => !(l.text.includes('?'))).slice(0, 2).map((l) => l.text);
    registerAiFixture('class_qa.suggest_answer', { text: teach.length ? `Good question. In class I said: ${teach.join(' ')} Have a look at the recording from this moment again, and ask me if it is still unclear.` : 'Good question. Let us go over this at the start of the next class.' });
  }
  const res = await ai.generateText({
    feature: 'class_qa',
    task: 'class_qa.suggest_answer',
    caller: ctx,
    system: 'You are helping a teacher answer a student question about a recorded class. Answer in 2-5 short sentences, in the teacher\'s voice, using only what was said in class. If the transcript does not cover it, say what to revise.',
    prompt: `Class: ${cls.title}\nThe student asked at ${Math.round(at)}s: "${q.text}"\n\nTranscript around that moment:\n${context}`,
    maxTokens: 400,
  });
  const suggestion = res.text.trim();
  await getDb().update(classQuestions).set({ aiSuggestion: suggestion }).where(eq(classQuestions.id, q.id));
  return { suggestion };
}
