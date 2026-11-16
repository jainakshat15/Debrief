import 'server-only';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { assignmentAudiences, assignments, submissions } from '@/db/schema';
import type { TeacherContext } from '@/lib/context';
import { getDb } from '@/lib/db';
import { isEnabled } from '@/lib/features';
import { workState, type WorkState } from '../policy';
import { remindedToday } from './reminders';
import { assignedStudents, type RosterStudent } from './roster';
import { countStates } from './teacher';

/**
 * Read-only overviews of a teacher's assignments for other screens: the content library (assignments listed next
 * to content, as in the prototype) and the class page's Submissions tab. Both return nothing when `assignments` is
 * off, so callers don't need their own check (they still should, to hide the UI).
 */

export interface AssignmentOverviewRow {
  id: string;
  title: string;
  status: 'draft' | 'shared' | 'closed';
  /** Null when `difficulty` is off. */
  difficulty: 'easy' | 'medium' | 'hard' | null;
  subjectId: string | null;
  chapterId: string | null;
  topicIds: string[];
  classId: string | null;
  marks: number;
  dueAt: Date | null;
  createdAt: Date;
  batchIds: string[];
  /** Students it's given to (batches + named students). */
  assigned: number;
  /** Handed in: submitted, late or graded. */
  handedIn: number;
  toGrade: number;
  /** Average final mark of graded work, as a whole percent of the marks; null when nothing is graded. */
  averagePercent: number | null;
  files: number;
  material: number;
}

type Db = ReturnType<typeof getDb>;

async function ownAssignments(ctx: TeacherContext, db: Db, classId?: string) {
  return db
    .select()
    .from(assignments)
    .where(
      and(
        eq(assignments.orgId, ctx.orgId),
        eq(assignments.teacherId, ctx.userId),
        classId ? eq(assignments.classId, classId) : undefined,
      ),
    )
    .orderBy(desc(assignments.createdAt));
}

/** Every assignment of the teacher in the active workspace (optionally one class's), with hand-in counts. */
export async function listAssignmentOverview(
  ctx: TeacherContext,
  opts: { classId?: string } = {},
  now = new Date(),
): Promise<AssignmentOverviewRow[]> {
  if (!isEnabled(ctx, 'assignments')) return [];
  const db = getDb();
  const rows = await ownAssignments(ctx, db, opts.classId);
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const [audience, subs, rosters] = await Promise.all([
    db
      .select()
      .from(assignmentAudiences)
      .where(and(eq(assignmentAudiences.orgId, ctx.orgId), inArray(assignmentAudiences.assignmentId, ids))),
    db
      .select()
      .from(submissions)
      .where(and(eq(submissions.orgId, ctx.orgId), inArray(submissions.assignmentId, ids))),
    Promise.all(rows.map((a) => assignedStudents(ctx.orgId, a.id, db))),
  ]);
  const difficultyOn = isEnabled(ctx, 'difficulty');
  return rows.map((a, i) => {
    const roster = rosters[i] ?? [];
    const mine = subs.filter((s) => s.assignmentId === a.id);
    const byStudent = new Map(mine.map((s) => [s.studentId, s]));
    const counts = countStates(roster.map((r) => workState(a, byStudent.get(r.id), now)));
    const graded = mine.filter((s) => s.status === 'graded' && s.score !== null && a.marks > 0);
    return {
      id: a.id,
      title: a.title,
      status: a.status === 'published' ? 'shared' : a.status,
      difficulty: difficultyOn && a.difficulty !== 'mixed' ? a.difficulty : null,
      subjectId: a.subjectId,
      chapterId: a.chapterId,
      topicIds: a.topicIds,
      classId: a.classId,
      marks: a.marks,
      dueAt: a.dueAt,
      createdAt: a.createdAt,
      batchIds: audience.filter((x) => x.assignmentId === a.id && x.batchId).map((x) => x.batchId as string),
      assigned: counts.assigned,
      handedIn: counts.submitted + counts.late + counts.graded,
      toGrade: counts.toGrade,
      averagePercent: graded.length
        ? Math.round((graded.reduce((t, s) => t + (s.score ?? 0) / a.marks, 0) / graded.length) * 100)
        : null,
      files: a.attachmentFileIds.length,
      material: a.contentItemIds.length,
    };
  });
}

export interface ClassWorkCell {
  state: WorkState;
  /** Final mark when graded. */
  score: number | null;
  /** A reminder about this assignment already went to the student today (teacher's day). */
  remindedToday: boolean;
}

export interface ClassWorkGrid {
  assignments: {
    id: string;
    title: string;
    marks: number;
    dueAt: Date | null;
    status: 'shared' | 'closed';
  }[];
  students: RosterStudent[];
  /** cells[studentId][assignmentId]; missing = not given to that student. */
  cells: Record<string, Record<string, ClassWorkCell>>;
}

/** Sent assignments linked to one class, with each assigned student's state and mark (Submissions tab). */
export async function classWorkGrid(
  ctx: TeacherContext,
  classId: string,
  now = new Date(),
): Promise<ClassWorkGrid> {
  const empty: ClassWorkGrid = { assignments: [], students: [], cells: {} };
  if (!isEnabled(ctx, 'assignments')) return empty;
  const db = getDb();
  const rows = (await ownAssignments(ctx, db, classId)).filter((a) => a.status !== 'draft').reverse();
  if (!rows.length) return empty;
  const ids = rows.map((r) => r.id);
  const [subs, rosters] = await Promise.all([
    db
      .select()
      .from(submissions)
      .where(and(eq(submissions.orgId, ctx.orgId), inArray(submissions.assignmentId, ids))),
    Promise.all(rows.map((a) => assignedStudents(ctx.orgId, a.id, db))),
  ]);
  const students = new Map<string, RosterStudent>();
  const cells: ClassWorkGrid['cells'] = {};
  rows.forEach((a, i) => {
    for (const st of rosters[i] ?? []) {
      students.set(st.id, st);
      const sub = subs.find((s) => s.assignmentId === a.id && s.studentId === st.id);
      (cells[st.id] ??= {})[a.id] = {
        state: workState(a, sub, now),
        score: sub?.status === 'graded' ? sub.score : null,
        remindedToday: remindedToday(sub?.remindedAt, now, ctx.timeZone),
      };
    }
  });
  return {
    assignments: rows.map((a) => ({
      id: a.id,
      title: a.title,
      marks: a.marks,
      dueAt: a.dueAt,
      status: a.status === 'closed' ? 'closed' : 'shared',
    })),
    students: [...students.values()].sort((x, y) => x.name.localeCompare(y.name)),
    cells,
  };
}
