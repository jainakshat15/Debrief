import 'server-only';
import { and, eq, inArray } from 'drizzle-orm';
import {
  batchTeachers,
  classBatches,
  classes,
  enrollments,
  type ClassStatus,
} from '@/db/schema';
import type { StudentContext, TeacherContext } from '@/lib/context';
import { requireStudentFeature } from '@/lib/context';
import { getDb, inOrg, type Db, type Tx } from '@/lib/db';
import { notFound } from '@/lib/errors';
import type { FeatureKey } from '@/lib/features/keys';
import { logger } from '@/lib/logger';
import { canTransitionClass } from './status-machine';

/**
 * Class access for the recording family (recording, attendance, summaries, class_qa).
 * The scheduling feature owns the `classes` table; we read it directly (scoped by org) and only change the
 * lifecycle columns (status, endedAt, failureReason, review fields) through the functions below.
 */
export type ClassRow = typeof classes.$inferSelect;

/** Classes a teacher can manage: they host it, they teach one of its batches, or they run the workspace. */
export async function loadTeacherClass(ctx: TeacherContext, classId: string, db: Db = getDb()) {
  const [cls] = await db
    .select()
    .from(classes)
    .where(inOrg(classes, ctx.orgId, eq(classes.id, classId)))
    .limit(1);
  if (!cls) throw notFound('Class');
  if (cls.teacherId === ctx.userId || ctx.isOrgAdmin) return cls;
  const [co] = await db
    .select({ batchId: classBatches.batchId })
    .from(classBatches)
    .innerJoin(batchTeachers, eq(batchTeachers.batchId, classBatches.batchId))
    .where(and(eq(classBatches.classId, cls.id), eq(batchTeachers.userId, ctx.userId)))
    .limit(1);
  if (!co) throw notFound('Class');
  return cls;
}

export async function classBatchIds(classId: string, db: Db = getDb()): Promise<string[]> {
  const rows = await db
    .select({ batchId: classBatches.batchId })
    .from(classBatches)
    .where(eq(classBatches.classId, classId));
  return rows.map((r) => r.batchId);
}

/**
 * A class as seen by a student: they must be enrolled (active) in one of its batches, and `feature` must be on
 * (student side) for the class's teacher. Returns the class, the student's roster id and their batch ids in it.
 */
export async function loadStudentClass(
  ctx: StudentContext,
  classId: string,
  feature: FeatureKey,
  db: Db = getDb(),
) {
  const [cls] = await db.select().from(classes).where(eq(classes.id, classId)).limit(1);
  if (!cls) throw notFound('Class');
  const roster = ctx.rosters.find((r) => r.orgId === cls.orgId);
  if (!roster) throw notFound('Class');
  const batchIds = await classBatchIds(cls.id, db);
  const mine = batchIds.length
    ? await db
        .select({ batchId: enrollments.batchId })
        .from(enrollments)
        .where(
          and(
            eq(enrollments.studentId, roster.studentId),
            eq(enrollments.status, 'active'),
            inArray(enrollments.batchId, batchIds),
          ),
        )
    : [];
  if (mine.length === 0) throw notFound('Class');
  await requireStudentFeature(ctx, feature, { teacherId: cls.teacherId, orgId: cls.orgId });
  return { cls, studentId: roster.studentId, batchIds: mine.map((m) => m.batchId) };
}

/**
 * Moves a class to `to` if the lifecycle allows it (see status-machine). Returns true when the row changed.
 * Illegal transitions are ignored and logged (late or duplicate webhooks).
 */
export async function setClassStatus(
  ref: { orgId: string; classId: string },
  to: ClassStatus,
  extra: { failureReason?: string | null; endedAt?: Date | null; reviewedAt?: Date | null } = {},
  db: Db | Tx = getDb(),
): Promise<boolean> {
  const [cls] = await db
    .select({ status: classes.status })
    .from(classes)
    .where(inOrg(classes, ref.orgId, eq(classes.id, ref.classId)))
    .limit(1);
  if (!cls) return false;
  if (!canTransitionClass(cls.status, to)) {
    logger.info({ classId: ref.classId, from: cls.status, to }, 'class status: transition ignored');
    return false;
  }
  if (cls.status === to && extra.failureReason === undefined && !extra.endedAt && !extra.reviewedAt) {
    return false;
  }
  // Compare-and-set on the status we checked: a concurrent change (the teacher cancelling while a webhook
  // arrives) wins instead of being overwritten.
  const moved = await db
    .update(classes)
    .set({
      status: to,
      ...(extra.failureReason !== undefined
        ? { failureReason: extra.failureReason }
        : to !== 'failed'
          ? { failureReason: null }
          : {}),
      ...(extra.endedAt !== undefined ? { endedAt: extra.endedAt } : {}),
      ...(extra.reviewedAt !== undefined ? { reviewedAt: extra.reviewedAt } : {}),
    })
    .where(inOrg(classes, ref.orgId, eq(classes.id, ref.classId), eq(classes.status, cls.status)))
    .returning({ id: classes.id });
  if (!moved.length) logger.info({ classId: ref.classId, from: cls.status, to }, 'class status: changed concurrently, skipped');
  return moved.length > 0;
}
