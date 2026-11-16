import 'server-only';
import { and, asc, eq, max } from 'drizzle-orm';
import { classActionItems, classInvites, students } from '@/db/schema';
import { loadTeacherClass } from '@/features/recording';
import type { TeacherContext } from '@/lib/context';
import { getDb } from '@/lib/db';
import { notFound, validation } from '@/lib/errors';
import { requireFeature } from '@/lib/features/engine';
import { track } from '@/lib/usage';
import { sectionsOf } from './service';
import { summaryOf } from './data';

export interface ActionItemView {
  id: string;
  text: string;
  done: boolean;
  dueAt: string | null;
  source: 'ai' | 'teacher' | 'student' | 'system';
  studentId: string | null;
  studentName: string | null;
}

export interface ActionItemsData {
  classId: string;
  status: string;
  /** Teacher follow-ups ("Only you see these"). */
  mine: ActionItemView[];
  /** Student to-dos: for everyone (studentId null) or one student. */
  students: ActionItemView[];
  /** Students see their to-dos once the summary is shared and the "Action items" section is on. */
  sharing: 'shared' | 'not_shared' | 'section_off';
  sharedWith: number;
  roster: { id: string; name: string }[];
}

/** The Action items tab: the teacher's follow-ups and the students' to-dos for one class. */
export async function getActionItems(ctx: TeacherContext, classId: string): Promise<ActionItemsData> {
  requireFeature(ctx, 'summaries');
  const cls = await loadTeacherClass(ctx, classId);
  const db = getDb();
  const [rows, roster, summary] = await Promise.all([
    db
      .select({ item: classActionItems, studentName: students.name })
      .from(classActionItems)
      .leftJoin(students, eq(students.id, classActionItems.studentId))
      .where(and(eq(classActionItems.orgId, cls.orgId), eq(classActionItems.classId, cls.id)))
      .orderBy(asc(classActionItems.position), asc(classActionItems.createdAt)),
    db
      .select({ id: students.id, name: students.name })
      .from(classInvites)
      .innerJoin(students, eq(students.id, classInvites.studentId))
      .where(and(eq(classInvites.orgId, cls.orgId), eq(classInvites.classId, cls.id)))
      .orderBy(asc(students.name)),
    summaryOf(cls.id),
  ]);
  const view = (r: (typeof rows)[number]): ActionItemView => ({
    id: r.item.id,
    text: r.item.text,
    done: Boolean(r.item.doneAt),
    dueAt: r.item.dueAt?.toISOString() ?? null,
    source: r.item.source,
    studentId: r.item.studentId,
    studentName: r.studentName,
  });
  const sectionOn = sectionsOf(cls.sections).todos;
  const shared = Boolean(summary?.publishedAt) && summary?.status === 'ready';
  return {
    classId: cls.id,
    status: cls.status,
    mine: rows.filter((r) => r.item.audience === 'teacher').map(view),
    students: rows.filter((r) => r.item.audience === 'student').map(view),
    sharing: !sectionOn ? 'section_off' : shared ? 'shared' : 'not_shared',
    sharedWith: shared ? roster.length : 0,
    roster,
  };
}

async function ownItem(ctx: TeacherContext, id: string) {
  const [row] = await getDb()
    .select()
    .from(classActionItems)
    .where(and(eq(classActionItems.id, id), eq(classActionItems.orgId, ctx.orgId)))
    .limit(1);
  if (!row) throw notFound('Action item');
  // Checks the viewer may manage this class (owner / co-teacher / admin), NOT_FOUND otherwise.
  await loadTeacherClass(ctx, row.classId);
  return row;
}

export async function addActionItem(
  ctx: TeacherContext,
  input: { classId: string; audience: 'teacher' | 'student'; text: string; studentId?: string | null; dueAt?: Date | null },
) {
  requireFeature(ctx, 'summaries');
  const cls = await loadTeacherClass(ctx, input.classId);
  const db = getDb();
  let studentId: string | null = null;
  if (input.audience === 'student' && input.studentId) {
    const [invite] = await db
      .select({ id: classInvites.studentId })
      .from(classInvites)
      .where(and(eq(classInvites.classId, cls.id), eq(classInvites.studentId, input.studentId)))
      .limit(1);
    if (!invite) throw validation({ studentId: ['Pick a student of this class.'] });
    studentId = invite.id;
  }
  const [last] = await db
    .select({ pos: max(classActionItems.position) })
    .from(classActionItems)
    .where(eq(classActionItems.classId, cls.id));
  const [row] = await db
    .insert(classActionItems)
    .values({
      orgId: cls.orgId,
      classId: cls.id,
      audience: input.audience,
      studentId,
      text: input.text,
      dueAt: input.dueAt ?? null,
      source: 'teacher',
      position: (last?.pos ?? 0) + 1,
    })
    .returning({ id: classActionItems.id });
  await track(ctx, 'summaries.action_item_added', { classId: cls.id, audience: input.audience });
  return { id: row?.id ?? null };
}

export async function setActionItemDone(ctx: TeacherContext, input: { id: string; done: boolean }) {
  requireFeature(ctx, 'summaries');
  const row = await ownItem(ctx, input.id);
  await getDb()
    .update(classActionItems)
    .set({ doneAt: input.done ? new Date() : null })
    .where(eq(classActionItems.id, row.id));
  return { ok: true };
}

export async function deleteActionItem(ctx: TeacherContext, input: { id: string }) {
  requireFeature(ctx, 'summaries');
  const row = await ownItem(ctx, input.id);
  await getDb().delete(classActionItems).where(eq(classActionItems.id, row.id));
  return { ok: true };
}
