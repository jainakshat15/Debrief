import 'server-only';
import { and, asc, desc, eq, gte, inArray, isNull, lt, ne, notInArray, sql } from 'drizzle-orm';
import {
  assignmentAudiences,
  assignments,
  attendance,
  batches,
  batchTeachers,
  chapters,
  classBatches,
  classes,
  classInvites,
  classQuestionReplies,
  classQuestions,
  classTopics,
  conversations,
  enrollments,
  grades,
  messages,
  studentFlags,
  students,
  subjects,
  submissions,
  topics,
  users,
} from '@/db/schema';
import type { TeacherContext } from '@/lib/context';
import { getDb } from '@/lib/db';
import { addDays, startOfDayInZone } from '@/lib/dates';
import { isEnabled, requireFeature } from '@/lib/features';
import { waitingForReply as conversationsWaiting } from '@/features/messaging';

/**
 * Dashboard data read from shared tables. Each block is gated on the feature that owns its data and returns null
 * (hidden) when that feature is off. Counters for features built elsewhere (summaries' "Classes to review",
 * messaging's "Waiting for your reply") are implemented here as fallbacks until their owners ship them — see
 * docs/features/dashboard.md "Counter contract".
 */

// ---------------------------------------------------------------- classes to review (summaries)

export async function classesToReview(ctx: TeacherContext) {
  if (!isEnabled(ctx, 'summaries')) return null;
  const db = getDb();
  const rows = await db
    .select({ id: classes.id, title: classes.title, startsAt: classes.startsAt, endedAt: classes.endedAt })
    .from(classes)
    .where(and(eq(classes.orgId, ctx.orgId), eq(classes.teacherId, ctx.userId), eq(classes.status, 'needs_review')))
    .orderBy(asc(classes.startsAt));
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const [batchRows, topicCounts] = await Promise.all([
    db
      .select({ classId: classBatches.classId, name: batches.name })
      .from(classBatches)
      .innerJoin(batches, eq(batches.id, classBatches.batchId))
      .where(inArray(classBatches.classId, ids)),
    db
      .select({ classId: classTopics.classId, n: sql<number>`count(*)::int` })
      .from(classTopics)
      .where(inArray(classTopics.classId, ids))
      .groupBy(classTopics.classId),
  ]);
  return rows.map((r) => ({
    ...r,
    batchNames: batchRows.filter((b) => b.classId === r.id).map((b) => b.name),
    topicCount: topicCounts.find((t) => t.classId === r.id)?.n ?? 0,
  }));
}

// ---------------------------------------------------------------- waiting for your reply (messaging, class_qa)

export interface ReplyItem {
  kind: 'chat' | 'qa';
  id: string;
  name: string;
  text: string;
  at: Date;
  unread: number;
  context: string | null;
  href: string;
}

export async function waitingForReply(ctx: TeacherContext): Promise<{ chats: ReplyItem[]; questions: ReplyItem[] } | null> {
  if (!isEnabled(ctx, 'messaging')) return null;
  const db = getDb();
  // Which chats wait for this teacher is messaging's rule (current batch teachers, class owner, active members,
  // newest message from a student) — not stale `conversation_members` rows.
  const { conversationIds } = await conversationsWaiting({ userId: ctx.userId, orgId: ctx.orgId }, db);
  const unread = conversationIds.length
    ? await db
        .select({
          conversationId: conversations.id,
          kind: conversations.kind,
          convName: conversations.name,
          // Messages since the teacher last wrote in this chat.
          n: sql<number>`count(${messages.id}) filter (where ${messages.createdAt} > coalesce((select max(m2.created_at) from messages m2 where m2.conversation_id = ${conversations.id} and m2.author_id = ${ctx.userId} and m2.deleted_at is null), 'epoch'::timestamptz))::int`,
          lastAt: sql<Date>`max(${messages.createdAt})`,
        })
        .from(conversations)
        .innerJoin(messages, eq(messages.conversationId, conversations.id))
        .where(
          and(
            eq(conversations.orgId, ctx.orgId),
            inArray(conversations.id, conversationIds),
            isNull(messages.deletedAt),
            ne(messages.authorId, ctx.userId),
          ),
        )
        .groupBy(conversations.id, conversations.kind, conversations.name)
    : [];
  const chats: ReplyItem[] = [];
  for (const u of unread) {
    const [last] = await db
      .select({ body: messages.body, author: users.name, at: messages.createdAt })
      .from(messages)
      .leftJoin(users, eq(users.id, messages.authorId))
      .where(and(eq(messages.conversationId, u.conversationId), ne(messages.authorId, ctx.userId), isNull(messages.deletedAt)))
      .orderBy(desc(messages.createdAt))
      .limit(1);
    chats.push({
      kind: 'chat',
      id: u.conversationId,
      name: u.kind === 'direct' ? (last?.author ?? 'Student') : (u.convName ?? last?.author ?? 'Conversation'),
      text: last?.body ?? '',
      at: last?.at ?? new Date(u.lastAt),
      unread: u.n,
      context: u.kind === 'direct' ? null : (u.convName ?? null),
      href: `/teach/messages?c=${u.conversationId}`,
    });
  }
  const questions: ReplyItem[] = [];
  if (isEnabled(ctx, 'class_qa')) {
    const open = await db
      .select({
        id: classQuestions.id,
        text: classQuestions.text,
        at: classQuestions.createdAt,
        classId: classes.id,
        classTitle: classes.title,
        name: students.name,
      })
      .from(classQuestions)
      .innerJoin(classes, eq(classes.id, classQuestions.classId))
      .leftJoin(students, eq(students.id, classQuestions.studentId))
      .where(
        and(
          eq(classQuestions.orgId, ctx.orgId),
          eq(classes.teacherId, ctx.userId),
          eq(classQuestions.status, 'open'),
        ),
      )
      .orderBy(desc(classQuestions.createdAt));
    const answered = open.length
      ? await db
          .selectDistinct({ questionId: classQuestionReplies.questionId })
          .from(classQuestionReplies)
          .where(
            and(
              inArray(
                classQuestionReplies.questionId,
                open.map((q) => q.id),
              ),
              eq(classQuestionReplies.authorId, ctx.userId),
            ),
          )
      : [];
    const done = new Set(answered.map((a) => a.questionId));
    for (const q of open) {
      if (done.has(q.id)) continue;
      questions.push({
        kind: 'qa',
        id: q.id,
        name: q.name ?? 'Student',
        text: q.text,
        at: q.at,
        unread: 1,
        context: q.classTitle,
        href: `/teach/questions?q=${q.id}`,
      });
    }
  }
  chats.sort((a, b) => b.at.getTime() - a.at.getTime());
  return { chats, questions };
}

// ---------------------------------------------------------------- today & next 7 days (scheduling)

export async function upcomingClasses(ctx: TeacherContext, now = new Date()) {
  if (!isEnabled(ctx, 'scheduling')) return null;
  const db = getDb();
  const from = startOfDayInZone(now, ctx.timeZone);
  const to = addDays(from, 8);
  const rows = await db
    .select({
      id: classes.id,
      title: classes.title,
      startsAt: classes.startsAt,
      durationMin: classes.durationMin,
      status: classes.status,
      meetingUrl: classes.meetingUrl,
      reviewedAt: classes.reviewedAt,
      subject: subjects.name,
      chapter: chapters.name,
    })
    .from(classes)
    .leftJoin(subjects, eq(subjects.id, classes.subjectId))
    .leftJoin(chapters, eq(chapters.id, classes.chapterId))
    .where(
      and(
        eq(classes.orgId, ctx.orgId),
        eq(classes.teacherId, ctx.userId),
        gte(classes.startsAt, from),
        lt(classes.startsAt, to),
        ne(classes.status, 'cancelled'),
      ),
    )
    .orderBy(asc(classes.startsAt));
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const [batchRows, inviteRows] = await Promise.all([
    db
      .select({ classId: classBatches.classId, id: batches.id, name: batches.name })
      .from(classBatches)
      .innerJoin(batches, eq(batches.id, classBatches.batchId))
      .where(inArray(classBatches.classId, ids)),
    db
      .select({
        classId: classInvites.classId,
        total: sql<number>`count(*)::int`,
        accepted: sql<number>`count(*) filter (where ${classInvites.status} = 'accepted')::int`,
      })
      .from(classInvites)
      .where(inArray(classInvites.classId, ids))
      .groupBy(classInvites.classId),
  ]);
  return rows.map((r) => ({
    ...r,
    batches: batchRows.filter((b) => b.classId === r.id).map((b) => ({ id: b.id, name: b.name })),
    invites: inviteRows.find((i) => i.classId === r.id) ?? null,
  }));
}

// ---------------------------------------------------------------- how your batches are doing

function pct(a: number, b: number) {
  return b > 0 ? Math.round((a / b) * 100) : null;
}

export async function batchStats(ctx: TeacherContext) {
  requireFeature(ctx, 'dashboard');
  const db = getDb();
  const mine = await db
    .select({ id: batches.id, name: batches.name, kind: batches.kind, color: batches.color })
    .from(batches)
    .innerJoin(batchTeachers, eq(batchTeachers.batchId, batches.id))
    .where(and(eq(batches.orgId, ctx.orgId), eq(batchTeachers.userId, ctx.userId), isNull(batches.archivedAt)));
  if (!mine.length) return [];
  const members = await db
    .select({ batchId: enrollments.batchId, studentId: enrollments.studentId })
    .from(enrollments)
    .innerJoin(students, eq(students.id, enrollments.studentId))
    .where(
      and(
        inArray(
          enrollments.batchId,
          mine.map((b) => b.id),
        ),
        eq(enrollments.status, 'active'),
        isNull(students.archivedAt),
      ),
    );
  const allStudents = [...new Set(members.map((m) => m.studentId))];

  // work done (assignments): per batch audience
  const work = new Map<string, { given: number; done: number }>();
  if (isEnabled(ctx, 'assignments') && allStudents.length) {
    const aud = await db
      .select({ assignmentId: assignments.id, batchId: assignmentAudiences.batchId })
      .from(assignments)
      .innerJoin(assignmentAudiences, eq(assignmentAudiences.assignmentId, assignments.id))
      .where(
        and(
          eq(assignments.orgId, ctx.orgId),
          eq(assignments.teacherId, ctx.userId),
          inArray(assignments.status, ['published', 'closed']),
        ),
      );
    const subs = aud.length
      ? await db
          .select({ assignmentId: submissions.assignmentId, studentId: submissions.studentId, status: submissions.status })
          .from(submissions)
          .where(
            inArray(
              submissions.assignmentId,
              aud.map((a) => a.assignmentId),
            ),
          )
      : [];
    for (const b of mine) {
      const ids = aud.filter((a) => a.batchId === b.id).map((a) => a.assignmentId);
      const studentsIn = members.filter((m) => m.batchId === b.id).map((m) => m.studentId);
      const given = ids.length * studentsIn.length;
      const done = subs.filter(
        (s) =>
          ids.includes(s.assignmentId) &&
          studentsIn.includes(s.studentId) &&
          (s.status === 'submitted' || s.status === 'graded'),
      ).length;
      work.set(b.id, { given, done });
    }
  }
  const sources: ('assignment' | 'quiz')[] = [];
  if (isEnabled(ctx, 'assignments')) sources.push('assignment');
  if (isEnabled(ctx, 'quizzes')) sources.push('quiz');
  const gradeRows =
    sources.length && allStudents.length
      ? await db
          .select({ studentId: grades.studentId, score: grades.score, max: grades.maxScore })
          .from(grades)
          .where(
            and(
              eq(grades.orgId, ctx.orgId),
              eq(grades.teacherId, ctx.userId),
              inArray(grades.source, sources),
              inArray(grades.studentId, allStudents),
            ),
          )
      : [];
  const attRows =
    isEnabled(ctx, 'attendance') && allStudents.length
      ? await db
          .select({ studentId: attendance.studentId, status: attendance.status })
          .from(attendance)
          .innerJoin(classes, eq(classes.id, attendance.classId))
          .where(
            and(
              eq(attendance.orgId, ctx.orgId),
              eq(classes.teacherId, ctx.userId),
              inArray(attendance.studentId, allStudents),
              ne(attendance.status, 'excused'),
            ),
          )
      : [];
  const flagged =
    isEnabled(ctx, 'student_insights') && allStudents.length
      ? await db
          .select({ studentId: studentFlags.studentId })
          .from(studentFlags)
          .where(
            and(
              eq(studentFlags.orgId, ctx.orgId),
              eq(studentFlags.teacherId, ctx.userId),
              eq(studentFlags.status, 'open'),
            ),
          )
      : [];
  const flaggedSet = new Set(flagged.map((f) => f.studentId));

  return mine
    .map((b) => {
      const ids = new Set(members.filter((m) => m.batchId === b.id).map((m) => m.studentId));
      const g = gradeRows.filter((r) => ids.has(r.studentId));
      const a = attRows.filter((r) => ids.has(r.studentId));
      const w = work.get(b.id);
      return {
        ...b,
        students: ids.size,
        fallingBehind: [...ids].filter((id) => flaggedSet.has(id)).length,
        workDone: isEnabled(ctx, 'assignments') && w ? pct(w.done, w.given) : null,
        avgScore: g.length
          ? Math.round((g.reduce((s, r) => s + r.score, 0) / Math.max(1, g.reduce((s, r) => s + r.max, 0))) * 100)
          : null,
        attendance: isEnabled(ctx, 'attendance')
          ? pct(a.filter((r) => r.status === 'present' || r.status === 'late').length, a.length)
          : null,
      };
    })
    .filter((b) => b.students > 0)
    .sort((x, y) => (x.kind === 'cohort' ? 0 : 1) - (y.kind === 'cohort' ? 0 : 1) || y.students - x.students);
}

// ---------------------------------------------------------------- topics students struggle with (summaries)

export async function weakTopics(ctx: TeacherContext) {
  if (!isEnabled(ctx, 'summaries')) return null;
  const rows = await getDb()
    .select({
      id: classTopics.id,
      title: classTopics.title,
      signal: classTopics.signal,
      topicId: classTopics.topicId,
      topicName: topics.name,
      chapter: chapters.name,
      subject: subjects.name,
      classId: classes.id,
    })
    .from(classTopics)
    .innerJoin(classes, eq(classes.id, classTopics.classId))
    .leftJoin(topics, eq(topics.id, classTopics.topicId))
    .leftJoin(chapters, eq(chapters.id, topics.chapterId))
    .leftJoin(subjects, eq(subjects.id, topics.subjectId))
    .where(
      and(
        eq(classTopics.orgId, ctx.orgId),
        eq(classes.teacherId, ctx.userId),
        eq(classes.status, 'ready'),
        inArray(classTopics.signal, ['weak', 'mixed']),
      ),
    );
  const by = new Map<
    string,
    { key: string; name: string; group: string; weak: number; mixed: number; classes: Set<string>; topicId: string | null }
  >();
  for (const r of rows) {
    const key = r.topicId ?? `${r.classId}:${r.id}`;
    const cur = by.get(key) ?? {
      key,
      name: r.topicName ?? r.title,
      group: r.subject && r.chapter ? `${r.subject} › ${r.chapter}` : 'Other topics',
      weak: 0,
      mixed: 0,
      classes: new Set<string>(),
      topicId: r.topicId,
    };
    if (r.signal === 'weak') cur.weak++;
    else cur.mixed++;
    cur.classes.add(r.classId);
    by.set(key, cur);
  }
  return [...by.values()]
    .map((t) => ({ ...t, classes: t.classes.size }))
    .sort((a, b) => b.weak - a.weak || b.mixed - a.mixed);
}

// ---------------------------------------------------------------- syllabus covered (syllabus + summaries)

export async function syllabusCoverage(ctx: TeacherContext) {
  if (!isEnabled(ctx, 'syllabus')) return null;
  const db = getDb();
  const subjectRows = await db
    .select({ id: subjects.id, name: subjects.name })
    .from(subjects)
    .where(and(eq(subjects.orgId, ctx.orgId), eq(subjects.ownerId, ctx.userId)))
    .orderBy(asc(subjects.name));
  if (!subjectRows.length) return [];
  const topicRows = await db
    .select({ id: topics.id, name: topics.name, chapterId: topics.chapterId, subjectId: topics.subjectId, position: topics.position })
    .from(topics)
    .where(
      inArray(
        topics.subjectId,
        subjectRows.map((s) => s.id),
      ),
    )
    .orderBy(asc(topics.position));
  const chapterRows = await db
    .select({ id: chapters.id, name: chapters.name, subjectId: chapters.subjectId, position: chapters.position })
    .from(chapters)
    .where(
      inArray(
        chapters.subjectId,
        subjectRows.map((s) => s.id),
      ),
    )
    .orderBy(asc(chapters.position));
  const taught = new Map<string, 'good' | 'mixed' | 'weak' | 'taught'>();
  const planned = new Set<string>();
  const classRows = await db
    .select({ status: classes.status, planned: classes.plannedTopicIds, id: classes.id })
    .from(classes)
    .where(and(eq(classes.orgId, ctx.orgId), eq(classes.teacherId, ctx.userId), notInArray(classes.status, ['cancelled', 'failed'])));
  for (const c of classRows) if (c.status === 'scheduled') c.planned.forEach((t) => planned.add(t));
  if (isEnabled(ctx, 'summaries')) {
    const ct = await db
      .select({ topicId: classTopics.topicId, signal: classTopics.signal, classId: classTopics.classId })
      .from(classTopics)
      .innerJoin(classes, eq(classes.id, classTopics.classId))
      .where(and(eq(classTopics.orgId, ctx.orgId), eq(classes.teacherId, ctx.userId), eq(classes.status, 'ready')));
    for (const r of ct) {
      if (!r.topicId) continue;
      const prev = taught.get(r.topicId);
      const next = r.signal ?? 'taught';
      if (!prev || next === 'weak' || (next === 'mixed' && prev !== 'weak')) taught.set(r.topicId, next);
    }
    // Ready classes without an AI topic list yet count their planned topics as taught.
    const withTopics = new Set(ct.map((r) => r.classId));
    for (const c of classRows) {
      if (c.status !== 'ready' || withTopics.has(c.id)) continue;
      c.planned.forEach((t) => {
        if (!taught.has(t)) taught.set(t, 'taught');
      });
    }
  } else {
    for (const c of classRows) if (c.status === 'ready') c.planned.forEach((t) => taught.set(t, 'taught'));
  }
  return subjectRows.map((s) => {
    const ts = topicRows.filter((t) => t.subjectId === s.id);
    const covered = ts.filter((t) => taught.has(t.id)).length;
    return {
      ...s,
      covered,
      total: ts.length,
      chapters: chapterRows
        .filter((c) => c.subjectId === s.id)
        .map((c) => ({
          ...c,
          topics: ts
            .filter((t) => t.chapterId === c.id)
            .map((t) => ({
              id: t.id,
              name: t.name,
              state: taught.get(t.id) ?? (planned.has(t.id) ? 'planned' : 'not_yet'),
            })),
        })),
    };
  });
}
