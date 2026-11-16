import 'server-only';
import { and, asc, count, countDistinct, desc, eq, gte, inArray, isNull, lt, ne, sql, sum } from 'drizzle-orm';
import {
  aiUsage,
  attendance,
  batches,
  batchTeachers,
  classBatches,
  classes,
  classQuestions,
  contentItems,
  enrollments,
  grades,
  recordings,
  students,
  usageEvents,
} from '@/db/schema';
import { checkAiBudget } from '@/features/_admin';
import type { TeacherContext } from '@/lib/context';
import { getDb } from '@/lib/db';
import { addDays } from '@/lib/dates';
import { isEnabled, requireFeature } from '@/lib/features';
import { logger } from '@/lib/logger';

/**
 * "Class by class" and "Usage · last 30 days" on the teacher dashboard (prototype `dashInsights`). Read from shared
 * tables, scoped to the teacher's own classes in the active workspace; every series is gated by the feature that owns
 * its data and is left out (null) when that feature is off.
 */

// ---------------------------------------------------------------- class by class

/** Classes that happened (recorded and processed), newest first. */
const HAPPENED = ['needs_review', 'ready', 'completed'] as const;
export const CLASS_TREND_SIZE = 6;

export interface ClassPoint {
  id: string;
  title: string;
  startsAt: string;
  /** % of students present or late (excused left out). Null: `attendance` off or no attendance taken. */
  attendance: number | null;
  /** Average % on quizzes / graded work set from this class. Null: both features off or nothing marked. */
  score: number | null;
  /** Questions students asked on the recording. Null: `class_qa` off. */
  questions: number | null;
}

export interface ClassTrendView {
  /** `all` or a batch id. */
  key: string;
  label: string;
  /** Oldest first (left to right), up to CLASS_TREND_SIZE. */
  classes: ClassPoint[];
}

export interface ClassTrend {
  series: { attendance: boolean; score: boolean; questions: boolean };
  views: ClassTrendView[];
}

const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : null);

export async function classByClass(ctx: TeacherContext, now = new Date()): Promise<ClassTrend | null> {
  requireFeature(ctx, 'dashboard');
  const series = {
    attendance: isEnabled(ctx, 'attendance'),
    score: isEnabled(ctx, 'assignments') || isEnabled(ctx, 'quizzes'),
    questions: isEnabled(ctx, 'class_qa'),
  };
  if (!series.attendance && !series.score && !series.questions) return null;
  const db = getDb();
  const recent = await db
    .select({ id: classes.id, title: classes.title, startsAt: classes.startsAt })
    .from(classes)
    .where(
      and(
        eq(classes.orgId, ctx.orgId),
        eq(classes.teacherId, ctx.userId),
        inArray(classes.status, [...HAPPENED]),
        lt(classes.startsAt, now),
      ),
    )
    .orderBy(desc(classes.startsAt))
    .limit(60);
  if (recent.length === 0) return { series, views: [] };
  const recentIds = recent.map((c) => c.id);
  const [links, myBatches] = await Promise.all([
    db
      .select({ classId: classBatches.classId, batchId: classBatches.batchId })
      .from(classBatches)
      .where(inArray(classBatches.classId, recentIds)),
    db
      .select({ id: batches.id, name: batches.name })
      .from(batches)
      .innerJoin(batchTeachers, eq(batchTeachers.batchId, batches.id))
      .where(and(eq(batches.orgId, ctx.orgId), eq(batchTeachers.userId, ctx.userId), isNull(batches.archivedAt)))
      .orderBy(asc(batches.name)),
  ]);
  const viewDefs: { key: string; label: string; classIds: string[]; studentIds: Set<string> | null }[] = [
    { key: 'all', label: 'All batches', classIds: recentIds.slice(0, CLASS_TREND_SIZE), studentIds: null },
  ];
  const members = myBatches.length
    ? await db
        .select({ batchId: enrollments.batchId, studentId: enrollments.studentId })
        .from(enrollments)
        .innerJoin(students, eq(students.id, enrollments.studentId))
        .where(
          and(
            inArray(
              enrollments.batchId,
              myBatches.map((b) => b.id),
            ),
            eq(enrollments.status, 'active'),
            isNull(students.archivedAt),
          ),
        )
    : [];
  for (const b of myBatches) {
    const ids = recentIds.filter((id) => links.some((l) => l.classId === id && l.batchId === b.id));
    if (ids.length === 0) continue;
    viewDefs.push({
      key: b.id,
      label: b.name,
      classIds: ids.slice(0, CLASS_TREND_SIZE),
      studentIds: new Set(members.filter((m) => m.batchId === b.id).map((m) => m.studentId)),
    });
  }
  const shownIds = [...new Set(viewDefs.flatMap((v) => v.classIds))];
  const sources: ('assignment' | 'quiz')[] = [];
  if (isEnabled(ctx, 'assignments')) sources.push('assignment');
  if (isEnabled(ctx, 'quizzes')) sources.push('quiz');
  const [attRows, gradeRows, questionRows] = await Promise.all([
    series.attendance
      ? db
          .select({ classId: attendance.classId, studentId: attendance.studentId, status: attendance.status })
          .from(attendance)
          .where(
            and(eq(attendance.orgId, ctx.orgId), inArray(attendance.classId, shownIds), ne(attendance.status, 'excused')),
          )
      : Promise.resolve([]),
    sources.length
      ? db
          .select({ classId: grades.classId, studentId: grades.studentId, score: grades.score, max: grades.maxScore })
          .from(grades)
          .where(
            and(
              eq(grades.orgId, ctx.orgId),
              eq(grades.teacherId, ctx.userId),
              inArray(grades.classId, shownIds),
              inArray(grades.source, sources),
            ),
          )
      : Promise.resolve([]),
    series.questions
      ? db
          .select({ classId: classQuestions.classId, studentId: classQuestions.studentId })
          .from(classQuestions)
          .where(and(eq(classQuestions.orgId, ctx.orgId), inArray(classQuestions.classId, shownIds)))
      : Promise.resolve([]),
  ]);
  const byId = new Map(recent.map((c) => [c.id, c]));
  const views = viewDefs.map((v) => {
    const inView = (studentId: string | null) => v.studentIds === null || (studentId !== null && v.studentIds.has(studentId));
    const points = v.classIds
      .map((id): ClassPoint | null => {
        const c = byId.get(id);
        if (!c) return null;
        const att = attRows.filter((r) => r.classId === id && inView(r.studentId));
        const g = gradeRows.filter((r) => r.classId === id && inView(r.studentId));
        const maxSum = g.reduce((s, r) => s + r.max, 0);
        return {
          id,
          title: c.title,
          startsAt: c.startsAt.toISOString(),
          attendance: series.attendance
            ? pct(att.filter((r) => r.status === 'present' || r.status === 'late').length, att.length)
            : null,
          score: series.score && maxSum > 0 ? Math.round((g.reduce((s, r) => s + r.score, 0) / maxSum) * 100) : null,
          questions: series.questions
            ? questionRows.filter((r) => r.classId === id && inView(r.studentId)).length
            : null,
        };
      })
      .filter((p): p is ClassPoint => p !== null)
      .reverse();
    return { key: v.key, label: v.label, classes: points };
  });
  return { series, views };
}

// ---------------------------------------------------------------- usage · last 30 days

export const USAGE_DAYS = 30;

export interface TeacherUsage {
  /** Recording (null when `recording` is off). */
  recording: {
    classes: number;
    minutes: number;
    /** Minutes per week, oldest first (5 buckets ending today). */
    weeks: { start: string; minutes: number }[];
  } | null;
  ai: {
    /** AI spend in this workspace over the last 30 days (micro-USD). */
    spentMicroUsd: number;
    calls: number;
    /** This calendar month against the teacher's monthly AI budget (all workspaces), from the admin settings. */
    budget: { state: 'no_cap' | 'ok' | 'warning' | 'over'; spentMicroUsd: number; capMicroUsd: number } | null;
  };
  /** Students in this workspace who did something in the last 30 days (signed in, opened, handed in…). */
  activeStudents: number;
  /** Library items created in the last 30 days (null when `content_library` is off). */
  contentMade: number | null;
}

export async function teacherUsage(ctx: TeacherContext, now = new Date()): Promise<TeacherUsage> {
  requireFeature(ctx, 'dashboard');
  const db = getDb();
  const from = addDays(now, -USAGE_DAYS);
  const recordingOn = isEnabled(ctx, 'recording');
  const [recRows, aiRow, activeRow, contentRow, budget] = await Promise.all([
    recordingOn
      ? db
          .select({
            classId: recordings.classId,
            at: sql<Date>`coalesce(${recordings.startedAt}, ${classes.startsAt})`,
            seconds: recordings.durationSec,
          })
          .from(recordings)
          .innerJoin(classes, eq(classes.id, recordings.classId))
          .where(
            and(
              eq(recordings.orgId, ctx.orgId),
              eq(classes.teacherId, ctx.userId),
              inArray(recordings.status, ['done', 'processing']),
              gte(sql`coalesce(${recordings.startedAt}, ${classes.startsAt})`, from),
              lt(sql`coalesce(${recordings.startedAt}, ${classes.startsAt})`, now),
            ),
          )
      : Promise.resolve([]),
    db
      .select({ spent: sum(aiUsage.costMicroUsd), calls: count() })
      .from(aiUsage)
      .where(and(eq(aiUsage.orgId, ctx.orgId), eq(aiUsage.teacherId, ctx.userId), gte(aiUsage.createdAt, from))),
    db
      .select({ n: countDistinct(usageEvents.userId) })
      .from(usageEvents)
      .where(
        and(
          eq(usageEvents.orgId, ctx.orgId),
          eq(usageEvents.teacherId, ctx.userId),
          eq(usageEvents.role, 'student'),
          gte(usageEvents.createdAt, from),
        ),
      ),
    isEnabled(ctx, 'content_library')
      ? db
          .select({ n: count() })
          .from(contentItems)
          .where(
            and(eq(contentItems.orgId, ctx.orgId), eq(contentItems.ownerId, ctx.userId), gte(contentItems.createdAt, from)),
          )
      : Promise.resolve(null),
    checkAiBudget(ctx.userId).catch((err: unknown) => {
      logger.warn({ err }, 'dashboard usage: AI budget unavailable');
      return null;
    }),
  ]);
  let recording: TeacherUsage['recording'] = null;
  if (recordingOn) {
    const weeks = Array.from({ length: 5 }, (_, i) => {
      const end = addDays(now, -7 * (4 - i));
      const start = addDays(end, -7);
      return { start, end, minutes: 0 };
    });
    let seconds = 0;
    for (const r of recRows) {
      const s = r.seconds ?? 0;
      seconds += s;
      const at = new Date(r.at).getTime();
      const w = weeks.find((x) => at >= x.start.getTime() && at < x.end.getTime());
      if (w) w.minutes += s / 60;
    }
    recording = {
      classes: new Set(recRows.map((r) => r.classId)).size,
      minutes: Math.round(seconds / 60),
      weeks: weeks.map((w) => ({ start: w.start.toISOString(), minutes: Math.round(w.minutes) })),
    };
  }
  return {
    recording,
    ai: {
      spentMicroUsd: Number(aiRow[0]?.spent ?? 0),
      calls: aiRow[0]?.calls ?? 0,
      budget,
    },
    activeStudents: activeRow[0]?.n ?? 0,
    contentMade: contentRow ? (contentRow[0]?.n ?? 0) : null,
  };
}
