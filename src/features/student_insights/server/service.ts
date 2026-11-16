import 'server-only';
import { and, asc, desc, eq, inArray, isNotNull } from 'drizzle-orm';
import {
  assignmentAudiences,
  assignments,
  attendance,
  classBatches,
  classes,
  contentItems,
  insightSettings,
  quizAttempts,
  quizQuestions,
  studentFlags,
  studentNotes,
  submissions,
  topics,
  type ScoreByDifficulty,
} from '@/db/schema';
import type { TeacherContext } from '@/lib/context';
import { getDb } from '@/lib/db';
import { notFound, validation } from '@/lib/errors';
import { requireFeature } from '@/lib/features';
import { track } from '@/lib/usage';
import { assessRisk, type RiskThresholds } from '../risk';
import {
  attendanceStats,
  lastActivity,
  loadThresholds,
  marks,
  myStudents,
  unbatchedStudents,
  workStats,
  type InsightScope,
} from './data';
import { liveFlags } from './flags';

/** Teacher-facing student insights: the Students page, the profile, private notes, flags and thresholds. */

export function scopeOf(ctx: TeacherContext): InsightScope {
  return { orgId: ctx.orgId, teacherId: ctx.userId, features: ctx.features };
}

function pct(a: number, b: number): number | null {
  return b > 0 ? Math.round((a / b) * 100) : null;
}

export async function studentsOverview(ctx: TeacherContext, now = new Date()) {
  requireFeature(ctx, 'student_insights');
  const scope = scopeOf(ctx);
  const db = getDb();
  const [batched, unbatched] = await Promise.all([
    myStudents(scope, db),
    unbatchedStudents({ ...scope, isOrgAdmin: ctx.isOrgAdmin }, db),
  ]);
  const list = [...batched, ...unbatched];
  const ids = list.map((s) => s.id);
  const [work, markRows, att, flags, thresholds] = await Promise.all([
    workStats(scope, list, now, db),
    marks(scope, ids, db),
    attendanceStats(scope, ids, db),
    liveFlags(scope),
    loadThresholds(ctx.userId, db),
  ]);
  const rows = list.map((s) => {
    const w = work.get(s.id) ?? { assigned: 0, done: 0, missed: [] };
    const m = markRows.filter((r) => r.studentId === s.id);
    const earned = m.reduce((sum, r) => sum + r.score, 0);
    const possible = m.reduce((sum, r) => sum + r.maxScore, 0);
    const flag = flags.find((f) => f.studentId === s.id) ?? null;
    return {
      student: s,
      attendance: att ? (att.get(s.id) ?? { attended: 0, total: 0 }) : null,
      work: { done: w.done, assigned: w.assigned, overdue: w.missed.length },
      marksPct: pct(earned, possible),
      portal: s.userId !== null,
      flag: flag ? { id: flag.id, status: flag.status, riskScore: flag.riskScore, reasons: flag.reasons } : null,
    };
  });
  const batchMap = new Map<string, { id: string; name: string; kind: 'cohort' | 'group'; count: number }>();
  for (const s of list) {
    for (const b of s.batches) {
      const cur = batchMap.get(b.id) ?? { ...b, count: 0 };
      cur.count++;
      batchMap.set(b.id, cur);
    }
  }
  return {
    rows,
    batches: [...batchMap.values()].sort(
      (a, b) => (a.kind === 'cohort' ? 0 : 1) - (b.kind === 'cohort' ? 0 : 1) || a.name.localeCompare(b.name),
    ),
    /** Roster students in no batch (see `unbatchedStudents`); their rows have `batches: []`. */
    notInBatch: unbatched.length,
    thresholds,
    attendanceOn: att !== null,
  };
}

export type WorkRowStatus = 'marked' | 'to_mark' | 'overdue' | 'opened' | 'not_started' | 'done';

export async function requireMyStudent(ctx: TeacherContext, studentId: string) {
  const scope = scopeOf(ctx);
  const list = await myStudents(scope);
  const s =
    list.find((x) => x.id === studentId) ??
    (await unbatchedStudents({ ...scope, isOrgAdmin: ctx.isOrgAdmin })).find((x) => x.id === studentId);
  if (!s) throw notFound('Student');
  return s;
}

export async function studentProfile(ctx: TeacherContext, studentId: string, now = new Date()) {
  requireFeature(ctx, 'student_insights');
  const scope = scopeOf(ctx);
  const db = getDb();
  const student = await requireMyStudent(ctx, studentId);
  const [work, markRows, att, active, thresholds, flags, notes] = await Promise.all([
    workStats(scope, [student], now, db),
    marks(scope, [studentId], db),
    attendanceStats(scope, [studentId], db),
    lastActivity(scope, [studentId], db),
    loadThresholds(ctx.userId, db),
    liveFlags(scope),
    listNotes(ctx, studentId),
  ]);
  const w = work.get(studentId) ?? { assigned: 0, done: 0, missed: [] };
  const attendanceRow = att ? (att.get(studentId) ?? { attended: 0, total: 0 }) : null;
  const risk = assessRisk(
    {
      missed: w.missed,
      scores: markRows.map((m) => ({ pct: m.pct, at: m.at })),
      attendance: attendanceRow,
      lastActiveAt: active.get(studentId) ?? null,
      joinedAt: student.joinedAt,
      now,
    },
    thresholds,
  );
  const earned = markRows.reduce((s, r) => s + r.score, 0);
  const possible = markRows.reduce((s, r) => s + r.maxScore, 0);
  const quizMarks = markRows.filter((m) => m.source === 'quiz');

  // ---- work and marks (assignments)
  const workRows: {
    id: string;
    title: string;
    kind: 'assignment';
    classTitle: string | null;
    dueAt: Date | null;
    status: WorkRowStatus;
    score: number | null;
    marks: number;
    href: string;
  }[] = [];
  if (ctx.features.has('assignments')) {
    const batchIds = student.batches.map((b) => b.id);
    const list = await db
      .selectDistinct({ a: assignments, classTitle: classes.title })
      .from(assignments)
      .innerJoin(assignmentAudiences, eq(assignmentAudiences.assignmentId, assignments.id))
      .leftJoin(classes, eq(classes.id, assignments.classId))
      .where(
        and(
          eq(assignments.orgId, ctx.orgId),
          eq(assignments.teacherId, ctx.userId),
          inArray(assignments.status, ['published', 'closed']),
          batchIds.length
            ? inArray(assignmentAudiences.batchId, batchIds)
            : eq(assignmentAudiences.studentId, studentId),
        ),
      );
    const direct = await db
      .selectDistinct({ a: assignments, classTitle: classes.title })
      .from(assignments)
      .innerJoin(assignmentAudiences, eq(assignmentAudiences.assignmentId, assignments.id))
      .leftJoin(classes, eq(classes.id, assignments.classId))
      .where(
        and(
          eq(assignments.orgId, ctx.orgId),
          eq(assignments.teacherId, ctx.userId),
          inArray(assignments.status, ['published', 'closed']),
          eq(assignmentAudiences.studentId, studentId),
        ),
      );
    const all = new Map([...list, ...direct].map((r) => [r.a.id, r]));
    const subs = all.size
      ? await db
          .select()
          .from(submissions)
          .where(and(eq(submissions.studentId, studentId), inArray(submissions.assignmentId, [...all.keys()])))
      : [];
    for (const { a, classTitle } of all.values()) {
      const s = subs.find((x) => x.assignmentId === a.id);
      const due = s?.extendedDueAt ?? a.dueAt;
      const status: WorkRowStatus =
        s?.status === 'graded'
          ? 'marked'
          : s?.status === 'submitted'
            ? 'to_mark'
            : due && due.getTime() < now.getTime()
              ? 'overdue'
              : s?.openedAt
                ? 'opened'
                : 'not_started';
      workRows.push({
        id: a.id,
        title: a.title,
        kind: 'assignment',
        classTitle,
        dueAt: due,
        status,
        score: s?.status === 'graded' ? s.score : null,
        marks: a.marks,
        href: `/teach/assignments/${a.id}`,
      });
    }
    workRows.sort((x, y) => (y.dueAt?.getTime() ?? 0) - (x.dueAt?.getTime() ?? 0));
  }

  // ---- quiz-based topic understanding and score by difficulty
  const topicRows: { topicId: string; name: string; right: number; total: number }[] = [];
  const byDifficulty: Record<'easy' | 'medium' | 'hard', { right: number; total: number }> = {
    easy: { right: 0, total: 0 },
    medium: { right: 0, total: 0 },
    hard: { right: 0, total: 0 },
  };
  let quizzesTaken = 0;
  if (ctx.features.has('quizzes')) {
    const attempts = await db
      .select({ answers: quizAttempts.answers, byDifficulty: quizAttempts.byDifficulty })
      .from(quizAttempts)
      .innerJoin(contentItems, eq(contentItems.id, quizAttempts.contentItemId))
      .where(
        and(
          eq(quizAttempts.orgId, ctx.orgId),
          eq(quizAttempts.studentId, studentId),
          eq(contentItems.ownerId, ctx.userId),
          isNotNull(quizAttempts.submittedAt),
        ),
      );
    quizzesTaken = attempts.length;
    for (const at of attempts) {
      const d: ScoreByDifficulty = at.byDifficulty ?? {};
      for (const k of ['easy', 'medium', 'hard'] as const) {
        byDifficulty[k].right += d[k]?.right ?? 0;
        byDifficulty[k].total += d[k]?.total ?? 0;
      }
    }
    if (ctx.features.has('syllabus')) {
      const qids = [...new Set(attempts.flatMap((a) => a.answers.map((x) => x.questionId)))];
      if (qids.length) {
        const qs = await db
          .select({ id: quizQuestions.id, topicId: quizQuestions.topicId, name: topics.name })
          .from(quizQuestions)
          .innerJoin(topics, eq(topics.id, quizQuestions.topicId))
          .where(and(eq(quizQuestions.orgId, ctx.orgId), inArray(quizQuestions.id, qids)));
        const topicOf = new Map(qs.map((q) => [q.id, q]));
        const agg = new Map<string, { topicId: string; name: string; right: number; total: number }>();
        for (const at of attempts) {
          for (const ans of at.answers) {
            const q = topicOf.get(ans.questionId);
            if (!q?.topicId) continue;
            const cur = agg.get(q.topicId) ?? { topicId: q.topicId, name: q.name, right: 0, total: 0 };
            cur.total++;
            if (ans.correct) cur.right++;
            agg.set(q.topicId, cur);
          }
        }
        topicRows.push(...[...agg.values()].sort((a, b) => a.right / a.total - b.right / b.total));
      }
    }
  }

  // ---- classes (scheduling) with attendance (attendance)
  let classRows: { id: string; title: string; startsAt: Date; durationMin: number; status: string; attendance: string | null; minutes: number | null }[] = [];
  if (ctx.features.has('scheduling')) {
    const batchIds = student.batches.map((b) => b.id);
    if (batchIds.length) {
      const cls = await db
        .selectDistinct({
          id: classes.id,
          title: classes.title,
          startsAt: classes.startsAt,
          durationMin: classes.durationMin,
          status: classes.status,
        })
        .from(classes)
        .innerJoin(classBatches, eq(classBatches.classId, classes.id))
        .where(
          and(
            eq(classes.orgId, ctx.orgId),
            eq(classes.teacherId, ctx.userId),
            inArray(classBatches.batchId, batchIds),
          ),
        )
        .orderBy(desc(classes.startsAt))
        .limit(30);
      const attRows =
        ctx.features.has('attendance') && cls.length
          ? await db
              .select({ classId: attendance.classId, status: attendance.status, minutes: attendance.minutes })
              .from(attendance)
              .where(
                and(
                  eq(attendance.studentId, studentId),
                  inArray(
                    attendance.classId,
                    cls.map((c) => c.id),
                  ),
                ),
              )
          : [];
      classRows = cls
        .filter((c) => c.status !== 'cancelled')
        .map((c) => {
          const a = attRows.find((r) => r.classId === c.id);
          return { ...c, attendance: a?.status ?? null, minutes: a?.minutes ?? null };
        });
    }
  }

  // ---- activity timeline
  const activity: { id: string; kind: 'submitted' | 'graded' | 'quiz' | 'attended' | 'late' | 'joined'; text: string; at: Date }[] = [];
  if (ctx.features.has('assignments')) {
    const subs = await db
      .select({ id: submissions.id, title: assignments.title, submittedAt: submissions.submittedAt, late: submissions.late })
      .from(submissions)
      .innerJoin(assignments, eq(assignments.id, submissions.assignmentId))
      .where(
        and(
          eq(submissions.studentId, studentId),
          eq(assignments.teacherId, ctx.userId),
          isNotNull(submissions.submittedAt),
        ),
      )
      .orderBy(desc(submissions.submittedAt))
      .limit(14);
    for (const s of subs) {
      if (s.submittedAt) {
        activity.push({ id: `s-${s.id}`, kind: 'submitted', text: `Submitted ${s.title}${s.late ? ' (late)' : ''}`, at: s.submittedAt });
      }
    }
  }
  for (const m of quizMarks.slice(0, 14)) {
    activity.push({ id: `q-${m.title}-${m.at.getTime()}`, kind: 'quiz', text: `Finished ${m.title} · ${m.score}/${m.maxScore}`, at: m.at });
  }
  for (const c of classRows) {
    if (c.attendance === 'present') activity.push({ id: `c-${c.id}`, kind: 'attended', text: `Attended ${c.title}`, at: c.startsAt });
    if (c.attendance === 'late') activity.push({ id: `c-${c.id}`, kind: 'late', text: `Joined late: ${c.title}`, at: c.startsAt });
  }
  activity.push({ id: 'joined', kind: 'joined', text: 'Added to your students', at: student.joinedAt });
  activity.sort((a, b) => b.at.getTime() - a.at.getTime());

  const flag = flags.find((f) => f.studentId === studentId) ?? null;
  return {
    student,
    risk,
    flag,
    kpis: {
      attendance: attendanceRow,
      work: { done: w.done, assigned: w.assigned, overdue: w.missed.length },
      marks: { earned, possible, pct: pct(earned, possible) },
      quiz: {
        avg: quizMarks.length ? Math.round(quizMarks.reduce((s, m) => s + m.pct, 0) / quizMarks.length) : null,
        taken: quizzesTaken,
      },
    },
    workRows,
    topics: topicRows,
    byDifficulty: ctx.features.has('difficulty') ? byDifficulty : null,
    classes: classRows,
    activity: activity.slice(0, 14),
    notes,
    links: {
      messaging: ctx.features.has('messaging') ? `/teach/messages?student=${studentId}` : null,
    },
    features: {
      attendance: ctx.features.has('attendance'),
      quizzes: ctx.features.has('quizzes'),
      syllabus: ctx.features.has('syllabus'),
      assignments: ctx.features.has('assignments'),
      scheduling: ctx.features.has('scheduling'),
    },
  };
}

// ---------------------------------------------------------------- private notes (author only)

export async function listNotes(ctx: TeacherContext, studentId: string) {
  requireFeature(ctx, 'student_insights');
  return getDb()
    .select({ note: studentNotes, classTitle: classes.title })
    .from(studentNotes)
    .leftJoin(classes, eq(classes.id, studentNotes.classId))
    .where(
      and(
        eq(studentNotes.orgId, ctx.orgId),
        eq(studentNotes.studentId, studentId),
        eq(studentNotes.authorId, ctx.userId),
      ),
    )
    .orderBy(desc(studentNotes.pinned), desc(studentNotes.createdAt));
}

async function checkClass(ctx: TeacherContext, classId: string | null) {
  if (!classId) return;
  const [c] = await getDb()
    .select({ id: classes.id })
    .from(classes)
    .where(and(eq(classes.orgId, ctx.orgId), eq(classes.id, classId), eq(classes.teacherId, ctx.userId)))
    .limit(1);
  if (!c) throw validation({ classId: ['Pick one of your classes'] });
}

export async function addNote(ctx: TeacherContext, input: { studentId: string; text: string; classId: string | null }) {
  requireFeature(ctx, 'student_insights');
  await requireMyStudent(ctx, input.studentId);
  await checkClass(ctx, input.classId);
  const [row] = await getDb()
    .insert(studentNotes)
    .values({ orgId: ctx.orgId, studentId: input.studentId, authorId: ctx.userId, text: input.text, classId: input.classId })
    .returning({ id: studentNotes.id });
  await track(ctx, 'student_insights.note_added');
  return { id: row?.id ?? '' };
}

async function ownNote(ctx: TeacherContext, noteId: string) {
  const [n] = await getDb()
    .select()
    .from(studentNotes)
    .where(and(eq(studentNotes.orgId, ctx.orgId), eq(studentNotes.id, noteId), eq(studentNotes.authorId, ctx.userId)))
    .limit(1);
  if (!n) throw notFound('Note');
  return n;
}

export async function updateNote(
  ctx: TeacherContext,
  input: { noteId: string; text?: string; classId?: string | null; pinned?: boolean },
) {
  requireFeature(ctx, 'student_insights');
  const n = await ownNote(ctx, input.noteId);
  if (input.classId !== undefined) await checkClass(ctx, input.classId);
  await getDb()
    .update(studentNotes)
    .set({
      ...(input.text !== undefined ? { text: input.text, editedAt: new Date() } : {}),
      ...(input.classId !== undefined ? { classId: input.classId } : {}),
      ...(input.pinned !== undefined ? { pinned: input.pinned } : {}),
    })
    .where(eq(studentNotes.id, n.id));
}

export async function deleteNote(ctx: TeacherContext, noteId: string) {
  requireFeature(ctx, 'student_insights');
  const n = await ownNote(ctx, noteId);
  await getDb().delete(studentNotes).where(eq(studentNotes.id, n.id));
}

/** Classes for the note "Link to a class" picker (the student's classes first). */
export async function noteClassOptions(ctx: TeacherContext) {
  if (!ctx.features.has('scheduling')) return [];
  return getDb()
    .select({ id: classes.id, title: classes.title, startsAt: classes.startsAt })
    .from(classes)
    .where(and(eq(classes.orgId, ctx.orgId), eq(classes.teacherId, ctx.userId)))
    .orderBy(desc(classes.startsAt))
    .limit(40);
}

// ---------------------------------------------------------------- flags

/** Dismiss a flag: hidden until the snooze ends (or until the student recovers when no snooze is given). */
export async function dismissFlag(ctx: TeacherContext, input: { flagId: string; snoozeDays: number | null }) {
  requireFeature(ctx, 'student_insights');
  const now = new Date();
  const [row] = await getDb()
    .update(studentFlags)
    .set({
      status: 'dismissed',
      dismissedAt: now,
      dismissedById: ctx.userId,
      snoozedUntil: input.snoozeDays ? new Date(now.getTime() + input.snoozeDays * 86_400_000) : null,
    })
    .where(
      and(
        eq(studentFlags.orgId, ctx.orgId),
        eq(studentFlags.teacherId, ctx.userId),
        eq(studentFlags.id, input.flagId),
      ),
    )
    .returning({ id: studentFlags.id });
  if (!row) throw notFound('Flag');
  await track(ctx, 'student_insights.flag_dismissed');
}

export async function reopenFlag(ctx: TeacherContext, flagId: string) {
  requireFeature(ctx, 'student_insights');
  const [row] = await getDb()
    .update(studentFlags)
    .set({ status: 'open', dismissedAt: null, dismissedById: null, snoozedUntil: null })
    .where(
      and(
        eq(studentFlags.orgId, ctx.orgId),
        eq(studentFlags.teacherId, ctx.userId),
        eq(studentFlags.id, flagId),
        eq(studentFlags.status, 'dismissed'),
      ),
    )
    .returning({ id: studentFlags.id });
  if (!row) throw notFound('Flag');
}

/** Open flags with student names for the dashboard (riskiest first). */
export async function fallingBehind(ctx: TeacherContext) {
  requireFeature(ctx, 'student_insights');
  const list = await myStudents(scopeOf(ctx));
  const names = new Map(list.map((s) => [s.id, s.name]));
  const rows = await getDb()
    .select()
    .from(studentFlags)
    .where(
      and(
        eq(studentFlags.orgId, ctx.orgId),
        eq(studentFlags.teacherId, ctx.userId),
        eq(studentFlags.status, 'open'),
      ),
    )
    .orderBy(desc(studentFlags.riskScore), asc(studentFlags.createdAt));
  return rows
    .filter((r) => names.has(r.studentId))
    .map((r) => ({ flag: r, name: names.get(r.studentId) ?? '' }));
}

// ---------------------------------------------------------------- thresholds

export async function getThresholds(ctx: TeacherContext) {
  requireFeature(ctx, 'student_insights');
  return loadThresholds(ctx.userId);
}

export async function saveThresholds(ctx: TeacherContext, t: RiskThresholds) {
  requireFeature(ctx, 'student_insights');
  await getDb()
    .insert(insightSettings)
    .values({ userId: ctx.userId, ...t })
    .onConflictDoUpdate({ target: insightSettings.userId, set: t });
}
