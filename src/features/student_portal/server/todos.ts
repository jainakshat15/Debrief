import 'server-only';
import { cache } from 'react';
import { and, eq, inArray, isNotNull, isNull, or } from 'drizzle-orm';
import { classActionItems, classBatches, classes, classSummaries, studentProgress } from '@/db/schema';
import type { StudentContext } from '@/lib/context';
import { getDb, type Db } from '@/lib/db';
import { notFound } from '@/lib/errors';
import { studentFeaturesFor } from '@/lib/features/engine';

/** Same rule as `portalOwners(ctx, 'summaries')` (home.ts), kept here so the two modules don't import each other. */
async function summaryOwners(ctx: StudentContext) {
  const out: { teacherId: string; orgId: string }[] = [];
  for (const t of ctx.teachers) {
    const side = await studentFeaturesFor(t);
    if (side.portal && side.features.has('summaries')) out.push(t);
  }
  return out;
}

/**
 * A student's class to-dos (student action items from the summaries feature) and which class summaries they read.
 *
 * A to-do is visible to a student when the class teacher has `summaries` (student side) and the portal on, the class
 * is ready, its summary is published to one of the student's batches with the Summary and Action items sections on,
 * and the to-do is for everyone in the class or for this student. It is done when the student ticked it off
 * (`student_progress`, kind `todo_done`) — or, for a to-do aimed at this one student, when the teacher ticked it.
 */

export interface StudentTodo {
  id: string;
  classId: string;
  classTitle: string;
  orgId: string;
  teacherId: string;
  studentId: string;
  text: string;
  dueAt: Date | null;
  done: boolean;
}

export interface VisibleSummary {
  classId: string;
  orgId: string;
  teacherId: string;
  studentId: string;
  read: boolean;
}

const ownerKey = (o: { teacherId: string; orgId: string }) => `${o.teacherId}|${o.orgId}`;

interface PublishedClass {
  classId: string;
  orgId: string;
  teacherId: string;
  title: string;
  studentId: string;
  todosOn: boolean;
}

/** Classes whose summary is published to the student (summaries + portal on for the class teacher). */
async function publishedClasses(ctx: StudentContext, db: Db): Promise<PublishedClass[]> {
  const owners = new Set((await summaryOwners(ctx)).map(ownerKey));
  const batchIds = ctx.rosters.flatMap((r) => r.batchIds);
  if (owners.size === 0 || batchIds.length === 0) return [];
  const rows = await db
    .selectDistinct({
      classId: classes.id,
      orgId: classes.orgId,
      teacherId: classes.teacherId,
      title: classes.title,
      sections: classes.sections,
      status: classSummaries.status,
      tldr: classSummaries.tldr,
      audience: classSummaries.audienceBatchIds,
      batchId: classBatches.batchId,
    })
    .from(classSummaries)
    .innerJoin(classes, eq(classes.id, classSummaries.classId))
    .innerJoin(classBatches, eq(classBatches.classId, classes.id))
    .where(
      and(
        isNotNull(classSummaries.publishedAt),
        eq(classes.status, 'ready'),
        inArray(classBatches.batchId, batchIds),
      ),
    );
  const out = new Map<string, PublishedClass>();
  for (const r of rows) {
    if (out.has(r.classId) || !owners.has(ownerKey(r))) continue;
    const roster = ctx.rosters.find((x) => x.orgId === r.orgId);
    if (!roster || !roster.batchIds.includes(r.batchId)) continue;
    // Same rule as the student summary page: a published version exists and it is shared with one of my batches.
    const hasVersion = r.status === 'ready' || (r.status !== 'pending' && !!r.tldr);
    const toMe = r.audience.length === 0 || r.audience.some((b) => roster.batchIds.includes(b));
    if (!hasVersion || !toMe || r.sections?.summary === false) continue;
    out.set(r.classId, {
      classId: r.classId,
      orgId: r.orgId,
      teacherId: r.teacherId,
      title: r.title,
      studentId: roster.studentId,
      todosOn: r.sections?.todos !== false,
    });
  }
  return [...out.values()];
}

async function load(ctx: StudentContext, db: Db = getDb()) {
  const published = await publishedClasses(ctx, db);
  if (published.length === 0) return { todos: [] as StudentTodo[], summaries: [] as VisibleSummary[] };
  const byClass = new Map(published.map((p) => [p.classId, p]));
  const withTodos = published.filter((p) => p.todosOn).map((p) => p.classId);
  const [items, progress] = await Promise.all([
    withTodos.length
      ? db
          .select()
          .from(classActionItems)
          .where(
            and(
              inArray(classActionItems.classId, withTodos),
              eq(classActionItems.audience, 'student'),
              or(isNull(classActionItems.studentId), inArray(classActionItems.studentId, ctx.studentIds)),
            ),
          )
      : Promise.resolve([]),
    db
      .select({ kind: studentProgress.kind, refId: studentProgress.refId })
      .from(studentProgress)
      .where(
        and(
          inArray(studentProgress.studentId, ctx.studentIds),
          inArray(
            studentProgress.classId,
            published.map((p) => p.classId),
          ),
        ),
      ),
  ]);
  const ticked = new Set(progress.filter((p) => p.kind === 'todo_done').map((p) => p.refId));
  const read = new Set(progress.filter((p) => p.kind === 'summary_read').map((p) => p.refId));
  const todos: StudentTodo[] = [];
  for (const it of items) {
    const cls = byClass.get(it.classId);
    if (!cls || it.orgId !== cls.orgId) continue;
    if (it.studentId && it.studentId !== cls.studentId) continue;
    todos.push({
      id: it.id,
      classId: cls.classId,
      classTitle: cls.title,
      orgId: cls.orgId,
      teacherId: cls.teacherId,
      studentId: cls.studentId,
      text: it.text,
      dueAt: it.dueAt,
      done: ticked.has(it.id) || (it.studentId !== null && it.doneAt !== null),
    });
  }
  todos.sort(
    (a, b) =>
      (a.dueAt?.getTime() ?? Number.MAX_SAFE_INTEGER) - (b.dueAt?.getTime() ?? Number.MAX_SAFE_INTEGER) ||
      a.text.localeCompare(b.text),
  );
  const summaries = published.map((p) => ({
    classId: p.classId,
    orgId: p.orgId,
    teacherId: p.teacherId,
    studentId: p.studentId,
    read: read.has(p.classId),
  }));
  return { todos, summaries };
}

/** All of the student's visible class to-dos and summaries (cached per request). */
export const studentClassExtras = cache((ctx: StudentContext) => load(ctx));

export async function studentTodos(ctx: StudentContext): Promise<StudentTodo[]> {
  return (await studentClassExtras(ctx)).todos;
}

/** Tick a to-do off (or un-tick it). Only to-dos the student can see. */
export async function setTodoDone(ctx: StudentContext, input: { id: string; done: boolean }, db: Db = getDb()) {
  const todo = (await load(ctx, db)).todos.find((t) => t.id === input.id);
  if (!todo) throw notFound('To-do');
  const where = and(
    eq(studentProgress.kind, 'todo_done'),
    eq(studentProgress.refId, todo.id),
    eq(studentProgress.studentId, todo.studentId),
  );
  if (input.done) {
    await db
      .insert(studentProgress)
      .values({
        orgId: todo.orgId,
        studentId: todo.studentId,
        classId: todo.classId,
        kind: 'todo_done',
        refId: todo.id,
        doneAt: new Date(),
      })
      .onConflictDoNothing();
  } else {
    await db.delete(studentProgress).where(where);
  }
  return { id: todo.id, done: input.done, classId: todo.classId, teacherId: todo.teacherId, orgId: todo.orgId };
}

/** Records that the student read a class summary (idempotent). Only summaries shared with the student. */
export async function markSummaryRead(ctx: StudentContext, classId: string, db: Db = getDb()) {
  const summary = (await load(ctx, db)).summaries.find((s) => s.classId === classId);
  if (!summary) throw notFound('Summary');
  await db
    .insert(studentProgress)
    .values({
      orgId: summary.orgId,
      studentId: summary.studentId,
      classId,
      kind: 'summary_read',
      refId: classId,
      doneAt: new Date(),
    })
    .onConflictDoNothing();
  return { classId, teacherId: summary.teacherId, orgId: summary.orgId };
}
