import 'server-only';
import { and, countDistinct, eq, gte, isNull, ne, or, sql } from 'drizzle-orm';
import {
  batches,
  batchTeachers,
  classes,
  contentItems,
  conversationMembers,
  enrollments,
  messages,
  students,
} from '@/db/schema';
import { workToGradeSummary } from '@/features/assignments';
import type { TeacherContext } from '@/lib/context';
import { getDb, type Db } from '@/lib/db';
import { isEnabled } from '@/lib/features';
import { errorForLog, logger } from '@/lib/logger';

/** Nav badge by nav href ("/teach/messages" → 11, "/teach/assignments" → "1 to grade"). */
export type NavBadges = Record<string, number | string>;

/**
 * The counts next to the teacher's nav items, as in the prototype: Classes 7 · Messages 11 (unread) · Content library 14
 * · Assignments "1 to grade" · Students 10. Each count is read only when its owning feature is on (the nav item is
 * gone otherwise); zero shows nothing. A failure drops the badges, never the shell.
 */
export async function teacherNavBadges(ctx: TeacherContext, db: Db = getDb()): Promise<NavBadges> {
  const on = (key: Parameters<typeof isEnabled>[1]) => isEnabled(ctx, key);
  const count = async (key: string, run: () => Promise<number | string | null>) => {
    try {
      const value = await run();
      return value ? ([key, value] as const) : null;
    } catch (error) {
      logger.warn({ err: errorForLog(error), key }, 'nav badge failed');
      return null;
    }
  };
  const entries = await Promise.all([
    on('scheduling')
      ? count('/teach/classes', async () => {
          const [row] = await db
            .select({ n: sql<number>`count(*)::int` })
            .from(classes)
            .where(
              and(eq(classes.orgId, ctx.orgId), eq(classes.teacherId, ctx.userId), ne(classes.status, 'cancelled')),
            );
          return row?.n ?? 0;
        })
      : null,
    on('messaging')
      ? count('/teach/messages', async () => {
          const [row] = await db
            .select({ n: sql<number>`count(${messages.id})::int` })
            .from(conversationMembers)
            .innerJoin(messages, eq(messages.conversationId, conversationMembers.conversationId))
            .where(
              and(
                eq(conversationMembers.orgId, ctx.orgId),
                eq(conversationMembers.userId, ctx.userId),
                isNull(conversationMembers.archivedAt),
                isNull(messages.deletedAt),
                ne(messages.authorId, ctx.userId),
                or(isNull(conversationMembers.lastReadAt), gte(messages.createdAt, conversationMembers.lastReadAt)),
              ),
            );
          return row?.n ?? 0;
        })
      : null,
    on('content_library')
      ? count('/teach/library', async () => {
          const [row] = await db
            .select({ n: sql<number>`count(*)::int` })
            .from(contentItems)
            .where(
              and(
                eq(contentItems.orgId, ctx.orgId),
                eq(contentItems.ownerId, ctx.userId),
                ne(contentItems.status, 'archived'),
                // Quizzes live in the library only while `quizzes` is on (as on the library page).
                ...(on('quizzes') ? [] : [ne(contentItems.type, 'quiz')]),
              ),
            );
          return row?.n ?? 0;
        })
      : null,
    on('assignments')
      ? count('/teach/assignments', async () => {
          const { count: waiting } = await workToGradeSummary(ctx, db);
          return waiting ? `${waiting} to grade` : null;
        })
      : null,
    on('student_insights')
      ? count('/teach/students', async () => {
          const [row] = await db
            .select({ n: countDistinct(enrollments.studentId) })
            .from(enrollments)
            .innerJoin(students, eq(students.id, enrollments.studentId))
            .innerJoin(batches, eq(batches.id, enrollments.batchId))
            .innerJoin(batchTeachers, eq(batchTeachers.batchId, batches.id))
            .where(
              and(
                eq(batches.orgId, ctx.orgId),
                eq(batchTeachers.userId, ctx.userId),
                isNull(batches.archivedAt),
                eq(enrollments.status, 'active'),
                isNull(students.archivedAt),
              ),
            );
          return row?.n ?? 0;
        })
      : null,
  ]);
  return Object.fromEntries(entries.filter((e) => e !== null));
}

/** Puts the badges on nav items by href (items keep their own badge if they already have one). */
export function withNavBadges<G extends { items: { href: string; badge?: number | string }[] }>(
  groups: G[],
  badges: NavBadges,
): G[] {
  return groups.map((g) => ({
    ...g,
    items: g.items.map((i) => (i.badge === undefined && badges[i.href] !== undefined ? { ...i, badge: badges[i.href] } : i)),
  }));
}

