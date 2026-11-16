import 'server-only';
import { and, eq, inArray, isNotNull, isNull, or } from 'drizzle-orm';
import {
  classes,
  classInvites,
  classSummaries,
  contentItems,
  contentProgress,
  contentShares,
  enrollments,
  quizAttempts,
  students,
  usageEvents,
} from '@/db/schema';
import type { ContentType } from '@/db/schema/content';
import type { TeacherContext } from '@/lib/context';
import { getDb } from '@/lib/db';
import { isEnabled } from '@/lib/features';

/**
 * The "everything else" columns of the class Submissions grid (prototype `#class-grades`): for each student, whether
 * they read the class summary and opened / finished each item shared for this class (notes, flashcards, practice,
 * files, quizzes). Read-only; reads the shared tables directly, org-scoped. Each column is gated by its feature:
 * the summary needs `summaries`, content needs `content_library` (quizzes also `quizzes`).
 */

/** Event recorded when a student opens the published summary of a class (props `{ classId }`). */
export const SUMMARY_READ_EVENT = 'summaries.summary_read';

export type CompletionState = 'done' | 'opened' | 'not_started';

export interface CompletionColumn {
  id: string;
  kind: 'summary' | 'content';
  /** Content type for content columns. */
  type: ContentType | null;
  title: string;
  dueAt: Date | null;
}

export interface ClassCompletion {
  columns: CompletionColumn[];
  students: { id: string; name: string }[];
  /** cells[studentId][columnId]; missing = not shared with that student. */
  cells: Record<string, Record<string, CompletionState>>;
}

const EMPTY: ClassCompletion = { columns: [], students: [], cells: {} };

export async function classCompletion(ctx: TeacherContext, classId: string): Promise<ClassCompletion> {
  const summariesOn = isEnabled(ctx, 'summaries');
  const contentOn = isEnabled(ctx, 'content_library');
  if (!summariesOn && !contentOn) return EMPTY;
  const db = getDb();
  const [cls] = await db
    .select({ id: classes.id })
    .from(classes)
    .where(and(eq(classes.orgId, ctx.orgId), eq(classes.id, classId)))
    .limit(1);
  if (!cls) return EMPTY;

  const columns: CompletionColumn[] = [];
  const given = new Map<string, Set<string>>(); // columnId → studentIds
  const cells: ClassCompletion['cells'] = {};
  const set = (studentId: string, columnId: string, state: CompletionState) => {
    (cells[studentId] ??= {})[columnId] = state;
  };

  async function batchMembers(batchIds: readonly string[]) {
    if (!batchIds.length) return [];
    return db
      .select({ batchId: enrollments.batchId, studentId: enrollments.studentId })
      .from(enrollments)
      .where(
        and(eq(enrollments.orgId, ctx.orgId), inArray(enrollments.batchId, [...batchIds]), eq(enrollments.status, 'active')),
      );
  }

  // ---------------------------------------------------------------- summary
  if (summariesOn) {
    const [summary] = await db
      .select({ id: classSummaries.id, publishedAt: classSummaries.publishedAt, audienceBatchIds: classSummaries.audienceBatchIds })
      .from(classSummaries)
      .where(and(eq(classSummaries.orgId, ctx.orgId), eq(classSummaries.classId, classId), isNotNull(classSummaries.publishedAt)))
      .limit(1);
    if (summary) {
      const invited = await db
        .select({ studentId: classInvites.studentId })
        .from(classInvites)
        .where(and(eq(classInvites.orgId, ctx.orgId), eq(classInvites.classId, classId)));
      let ids = invited.map((i) => i.studentId);
      if (summary.audienceBatchIds.length) {
        const inBatches = new Set((await batchMembers(summary.audienceBatchIds)).map((m) => m.studentId));
        ids = ids.filter((id) => inBatches.has(id));
      }
      const column = { id: `summary:${summary.id}`, kind: 'summary' as const, type: null, title: 'Class summary', dueAt: null };
      columns.push(column);
      given.set(column.id, new Set(ids));
      const accounts = ids.length
        ? await db
            .select({ id: students.id, userId: students.userId })
            .from(students)
            .where(and(eq(students.orgId, ctx.orgId), inArray(students.id, ids), isNotNull(students.userId)))
        : [];
      const userIds = accounts.flatMap((a) => (a.userId ? [a.userId] : []));
      const reads = userIds.length
        ? await db
            .select({ userId: usageEvents.userId, props: usageEvents.props })
            .from(usageEvents)
            .where(
              and(
                eq(usageEvents.event, SUMMARY_READ_EVENT),
                eq(usageEvents.orgId, ctx.orgId),
                inArray(usageEvents.userId, userIds),
              ),
            )
        : [];
      const readers = new Set(reads.filter((r) => r.props.classId === classId).map((r) => r.userId));
      const byStudent = new Map(accounts.map((a) => [a.id, a.userId]));
      for (const id of ids) set(id, column.id, readers.has(byStudent.get(id) ?? null) ? 'done' : 'not_started');
    }
  }

  // ---------------------------------------------------------------- shared content
  if (contentOn) {
    const quizzesOn = isEnabled(ctx, 'quizzes');
    const shares = await db
      .select({
        itemId: contentShares.contentItemId,
        batchId: contentShares.batchId,
        studentId: contentShares.studentId,
        dueAt: contentShares.dueAt,
        title: contentItems.title,
        type: contentItems.type,
        createdAt: contentShares.createdAt,
      })
      .from(contentShares)
      .innerJoin(contentItems, eq(contentItems.id, contentShares.contentItemId))
      .where(
        and(
          eq(contentShares.orgId, ctx.orgId),
          isNull(contentShares.revokedAt),
          eq(contentItems.ownerId, ctx.userId),
          eq(contentItems.status, 'ready'),
          or(eq(contentShares.classId, classId), eq(contentItems.classId, classId)),
        ),
      );
    const visible = shares.filter((s) => s.type !== 'quiz' || quizzesOn);
    const members = await batchMembers([...new Set(visible.flatMap((s) => (s.batchId ? [s.batchId] : [])))]);
    const itemIds: string[] = [];
    for (const s of [...visible].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())) {
      if (!given.has(s.itemId)) {
        itemIds.push(s.itemId);
        columns.push({ id: s.itemId, kind: 'content', type: s.type, title: s.title, dueAt: s.dueAt });
        given.set(s.itemId, new Set());
      }
      const to = given.get(s.itemId);
      if (s.studentId) to?.add(s.studentId);
      if (s.batchId) for (const m of members) if (m.batchId === s.batchId) to?.add(m.studentId);
    }
    if (itemIds.length) {
      const [progress, attempts] = await Promise.all([
        db
          .select({ itemId: contentProgress.contentItemId, studentId: contentProgress.studentId, status: contentProgress.status })
          .from(contentProgress)
          .where(and(eq(contentProgress.orgId, ctx.orgId), inArray(contentProgress.contentItemId, itemIds))),
        quizzesOn
          ? db
              .select({ itemId: quizAttempts.contentItemId, studentId: quizAttempts.studentId, status: quizAttempts.status })
              .from(quizAttempts)
              .where(and(eq(quizAttempts.orgId, ctx.orgId), inArray(quizAttempts.contentItemId, itemIds)))
          : Promise.resolve([]),
      ]);
      for (const itemId of itemIds) {
        for (const studentId of given.get(itemId) ?? []) {
          const p = progress.find((x) => x.itemId === itemId && x.studentId === studentId);
          const a = attempts.filter((x) => x.itemId === itemId && x.studentId === studentId);
          const state: CompletionState =
            p?.status === 'done' || a.some((x) => x.status !== 'in_progress')
              ? 'done'
              : p || a.length
                ? 'opened'
                : 'not_started';
          set(studentId, itemId, state);
        }
      }
    }
  }

  const studentIds = [...new Set([...given.values()].flatMap((s) => [...s]))];
  const names = studentIds.length
    ? await db
        .select({ id: students.id, name: students.name })
        .from(students)
        .where(and(eq(students.orgId, ctx.orgId), inArray(students.id, studentIds)))
    : [];
  return {
    columns,
    students: names.sort((a, b) => a.name.localeCompare(b.name)),
    cells,
  };
}
