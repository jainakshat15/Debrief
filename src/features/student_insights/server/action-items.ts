import 'server-only';
import { and, asc, eq, inArray, isNotNull, isNull, or } from 'drizzle-orm';
import {
  classActionItems,
  classBatches,
  classes,
  classInvites,
  classSummaries,
  studentProgress,
} from '@/db/schema';
import type { TeacherContext } from '@/lib/context';
import { getDb } from '@/lib/db';
import { isEnabled, requireFeature } from '@/lib/features';
import { requireMyStudent } from './service';

/**
 * The student profile's "Action items" card: the student's to-dos from this teacher's classes (student action items
 * of the summaries feature, for everyone in the class or for this student) that the student can see — the class
 * summary is published with its Action items section on — and whether the student ticked each one off (the
 * student portal's `student_progress`; a to-do aimed at this one student also counts when the teacher ticked it).
 * Null when `summaries` is off (the card disappears).
 */

export interface StudentActionItem {
  id: string;
  text: string;
  dueAt: Date | null;
  done: boolean;
  classId: string;
  classTitle: string;
  classStartsAt: Date;
}

export async function studentActionItems(
  ctx: TeacherContext,
  studentId: string,
): Promise<{ items: StudentActionItem[]; done: number; total: number } | null> {
  requireFeature(ctx, 'student_insights');
  if (!isEnabled(ctx, 'summaries')) return null;
  const student = await requireMyStudent(ctx, studentId);
  const db = getDb();
  const batchIds = student.batches.map((b) => b.id);
  // Classes of this teacher the student belongs to: through one of their batches or a direct invite.
  const [viaBatch, viaInvite] = await Promise.all([
    batchIds.length
      ? db
          .selectDistinct({ id: classBatches.classId })
          .from(classBatches)
          .innerJoin(classes, eq(classes.id, classBatches.classId))
          .where(
            and(
              eq(classes.orgId, ctx.orgId),
              eq(classes.teacherId, ctx.userId),
              inArray(classBatches.batchId, batchIds),
            ),
          )
      : Promise.resolve([]),
    db
      .selectDistinct({ id: classInvites.classId })
      .from(classInvites)
      .innerJoin(classes, eq(classes.id, classInvites.classId))
      .where(
        and(
          eq(classes.orgId, ctx.orgId),
          eq(classes.teacherId, ctx.userId),
          eq(classInvites.studentId, studentId),
        ),
      ),
  ]);
  const classIds = [...new Set([...viaBatch, ...viaInvite].map((r) => r.id))];
  if (classIds.length === 0) return { items: [], done: 0, total: 0 };
  const rows = await db
    .select({
      id: classActionItems.id,
      text: classActionItems.text,
      dueAt: classActionItems.dueAt,
      doneAt: classActionItems.doneAt,
      forStudent: classActionItems.studentId,
      classId: classes.id,
      classTitle: classes.title,
      classStartsAt: classes.startsAt,
      sections: classes.sections,
    })
    .from(classActionItems)
    .innerJoin(classes, eq(classes.id, classActionItems.classId))
    .innerJoin(classSummaries, eq(classSummaries.classId, classes.id))
    .where(
      and(
        eq(classActionItems.orgId, ctx.orgId),
        inArray(classActionItems.classId, classIds),
        eq(classActionItems.audience, 'student'),
        or(isNull(classActionItems.studentId), eq(classActionItems.studentId, studentId)),
        isNotNull(classSummaries.publishedAt),
        eq(classes.status, 'ready'),
      ),
    )
    .orderBy(asc(classes.startsAt), asc(classActionItems.position));
  const visible = rows.filter((r) => r.sections?.summary !== false && r.sections?.todos !== false);
  const ticked = visible.length
    ? await db
        .select({ refId: studentProgress.refId })
        .from(studentProgress)
        .where(
          and(
            eq(studentProgress.orgId, ctx.orgId),
            eq(studentProgress.studentId, studentId),
            eq(studentProgress.kind, 'todo_done'),
            inArray(
              studentProgress.refId,
              visible.map((r) => r.id),
            ),
          ),
        )
    : [];
  const tickedIds = new Set(ticked.map((t) => t.refId));
  const items = visible
    .map((r) => ({
      id: r.id,
      text: r.text,
      dueAt: r.dueAt,
      done: tickedIds.has(r.id) || (r.forStudent !== null && r.doneAt !== null),
      classId: r.classId,
      classTitle: r.classTitle,
      classStartsAt: r.classStartsAt,
    }))
    // Open ones first (newest class first), then the ones ticked off.
    .sort((a, b) => Number(a.done) - Number(b.done) || b.classStartsAt.getTime() - a.classStartsAt.getTime());
  return { items, done: items.filter((i) => i.done).length, total: items.length };
}
