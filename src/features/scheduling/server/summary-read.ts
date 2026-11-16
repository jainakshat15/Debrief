import 'server-only';
import { and, eq, isNotNull, sql } from 'drizzle-orm';
import { classSummaries, usageEvents } from '@/db/schema';
import type { StudentContext } from '@/lib/context';
import { getDb } from '@/lib/db';
import { studentFeaturesFor } from '@/lib/features';
import { errorForLog, logger } from '@/lib/logger';
import { track } from '@/lib/usage';

/**
 * Usage event recorded the first time a student opens a class's published summary (props `{ classId }`). The class
 * Submissions grid (`assignments/server/class-progress.ts`) reads it for the "Read" column. Keep the names in sync.
 */
export const SUMMARY_READ_EVENT = 'summaries.summary_read';

/**
 * Records that a student opened the Summary tab of a class whose summary is published. Once per student and class;
 * nothing when the teacher's `summaries` student side is off. The class page has already checked the student may
 * see the class. Never throws (tracking must not break the page).
 */
export async function recordSummaryRead(
  ctx: StudentContext,
  c: { id: string; orgId: string; teacherId: string },
): Promise<boolean> {
  try {
    const side = await studentFeaturesFor({ teacherId: c.teacherId, orgId: c.orgId });
    if (!side.features.has('summaries')) return false;
    const db = getDb();
    const [published] = await db
      .select({ id: classSummaries.id })
      .from(classSummaries)
      .where(and(eq(classSummaries.orgId, c.orgId), eq(classSummaries.classId, c.id), isNotNull(classSummaries.publishedAt)))
      .limit(1);
    if (!published) return false;
    const [seen] = await db
      .select({ id: usageEvents.id })
      .from(usageEvents)
      .where(
        and(
          eq(usageEvents.event, SUMMARY_READ_EVENT),
          eq(usageEvents.userId, ctx.userId),
          eq(usageEvents.orgId, c.orgId),
          sql`${usageEvents.props}->>'classId' = ${c.id}`,
        ),
      )
      .limit(1);
    if (seen) return false;
    await track(ctx, SUMMARY_READ_EVENT, { classId: c.id }, { orgId: c.orgId, teacherId: c.teacherId });
    return true;
  } catch (error) {
    logger.warn({ err: errorForLog(error), classId: c.id }, 'scheduling: summary read not recorded');
    return false;
  }
}
