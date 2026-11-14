import 'server-only';
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lte, ne, or, sql } from 'drizzle-orm';
import {
  assignmentAudiences,
  assignments,
  batches,
  batchTeachers,
  classBatches,
  classes,
  classSummaries,
  contentItems,
  contentShares,
  enrollments,
  grades,
  organizations,
  quizAttempts,
  quizzes,
  students,
  submissions,
  users,
} from '@/db/schema';
import type { StudentContext } from '@/lib/context';
import { getDb, type Db } from '@/lib/db';
import { addDays } from '@/lib/dates';
import { notFound } from '@/lib/errors';
import { studentFeaturesFor } from '@/lib/features/engine';
import type { FeatureKey } from '@/lib/features/keys';

/**
 * Data for the blocks on the student home (/learn). Every query is scoped to the student's own roster ids and
 * enrolled batches, and to the teachers who have the block's feature (student side) AND the student portal on —
 * a teacher who turned a feature off leaves no trace on the home page.
 */

export interface Owner {
  teacherId: string;
  orgId: string;
}

/** The student's teachers for whom `feature` (student side) and the portal are on. */
export async function portalOwners(ctx: StudentContext, feature: FeatureKey): Promise<Owner[]> {
  const out: Owner[] = [];
  for (const t of ctx.teachers) {
    const side = await studentFeaturesFor(t);
    if (side.portal && side.features.has(feature)) out.push(t);
  }
  return out;
}

const ownerKey = (o: { teacherId: string; orgId: string }) => `${o.teacherId}|${o.orgId}`;
const allBatchIds = (ctx: StudentContext) => ctx.rosters.flatMap((r) => r.batchIds);

// ---------------------------------------------------------------- upcoming classes (scheduling)

export interface UpcomingClass {
  id: string;
  title: string;
  startsAt: string;
  durationMin: number;
  status: string;
  /** Started (or the bot is in the class). */
  live: boolean;
  /** Not held yet (or happening now). */
  upcoming: boolean;
  meetingUrl: string | null;
  teacherName: string;
  batchNames: string[];
  orgName: string;
}

export async function upcomingClasses(ctx: StudentContext, db: Db = getDb(), now = new Date()): Promise<UpcomingClass[]> {
  const owners = new Set((await portalOwners(ctx, 'scheduling')).map(ownerKey));
  const batchIds = allBatchIds(ctx);
  if (owners.size === 0 || batchIds.length === 0) return [];
  const rows = await db
    .selectDistinct({
      id: classes.id,
      orgId: classes.orgId,
      teacherId: classes.teacherId,
      title: classes.title,
      startsAt: classes.startsAt,
      durationMin: classes.durationMin,
      status: classes.status,
      meetingUrl: classes.meetingUrl,
      teacherName: users.name,
      orgName: organizations.name,
    })
    .from(classes)
    .innerJoin(classBatches, eq(classBatches.classId, classes.id))
    .innerJoin(users, eq(users.id, classes.teacherId))
    .innerJoin(organizations, eq(organizations.id, classes.orgId))
    .where(
      and(
        inArray(classBatches.batchId, batchIds),
        inArray(classes.status, ['scheduled', 'bot_joining', 'recording', 'ready']),
        gte(classes.startsAt, addDays(now, -30)),
        lte(classes.startsAt, addDays(now, 14)),
      ),
    )
    .orderBy(asc(classes.startsAt))
    .limit(40);
  const mine = rows.filter((r) => owners.has(ownerKey(r)));
  const isUpcoming = (r: (typeof rows)[number]) =>
    r.status !== 'ready' && r.startsAt.getTime() + r.durationMin * 60_000 > now.getTime();
  // Upcoming first (soonest first), then recent classes (newest first) — like the prototype's "Your classes".
  const visible = [
    ...mine.filter(isUpcoming),
    ...mine.filter((r) => r.status === 'ready').reverse(),
  ];
  const names = await batchNamesFor(
    visible.map((v) => v.id),
    batchIds,
    db,
  );
  return visible.slice(0, 6).map((r) => ({
    id: r.id,
    title: r.title,
    startsAt: r.startsAt.toISOString(),
    durationMin: r.durationMin,
    status: r.status,
    live: r.status !== 'ready' && (r.status !== 'scheduled' || r.startsAt.getTime() <= now.getTime()),
    upcoming: r.status !== 'ready',
    meetingUrl: r.meetingUrl,
    teacherName: r.teacherName,
    batchNames: names.get(r.id) ?? [],
    orgName: r.orgName,
  }));
}

async function batchNamesFor(classIds: string[], myBatchIds: string[], db: Db) {
  const out = new Map<string, string[]>();
  if (classIds.length === 0) return out;
  const rows = await db
    .select({ classId: classBatches.classId, name: batches.name })
    .from(classBatches)
    .innerJoin(batches, eq(batches.id, classBatches.batchId))
    .where(and(inArray(classBatches.classId, classIds), inArray(classBatches.batchId, myBatchIds)));
  for (const r of rows) out.set(r.classId, [...(out.get(r.classId) ?? []), r.name]);
  return out;
}

// ---------------------------------------------------------------- due work (assignments + quizzes)

export interface DueItem {
  id: string;
  kind: 'assignment' | 'quiz';
  title: string;
  dueAt: string | null;
  overdue: boolean;
  marks: number | null;
  teacherName: string;
  href: string;
}

export async function dueWork(ctx: StudentContext, db: Db = getDb(), now = new Date()): Promise<DueItem[]> {
  const [asgOwners, quizOwners] = await Promise.all([portalOwners(ctx, 'assignments'), portalOwners(ctx, 'quizzes')]);
  const batchIds = allBatchIds(ctx);
  const out: DueItem[] = [];
  if (asgOwners.length && (batchIds.length || ctx.studentIds.length)) {
    const okOwners = new Set(asgOwners.map(ownerKey));
    const rows = await db
      .selectDistinct({
        id: assignments.id,
        orgId: assignments.orgId,
        teacherId: assignments.teacherId,
        title: assignments.title,
        dueAt: assignments.dueAt,
        marks: assignments.marks,
        teacherName: users.name,
      })
      .from(assignments)
      .innerJoin(assignmentAudiences, eq(assignmentAudiences.assignmentId, assignments.id))
      .innerJoin(users, eq(users.id, assignments.teacherId))
      .where(
        and(
          eq(assignments.status, 'published'),
          or(
            batchIds.length ? inArray(assignmentAudiences.batchId, batchIds) : sql`false`,
            inArray(assignmentAudiences.studentId, ctx.studentIds),
          ),
        ),
      );
    const done = rows.length
      ? await db
          .select({ assignmentId: submissions.assignmentId })
          .from(submissions)
          .where(
            and(
              inArray(submissions.assignmentId, rows.map((r) => r.id)),
              inArray(submissions.studentId, ctx.studentIds),
              inArray(submissions.status, ['submitted', 'graded']),
            ),
          )
      : [];
    const doneSet = new Set(done.map((d) => d.assignmentId));
    for (const r of rows) {
      if (!okOwners.has(ownerKey(r)) || doneSet.has(r.id)) continue;
      out.push({
        id: r.id,
        kind: 'assignment',
        title: r.title,
        dueAt: r.dueAt?.toISOString() ?? null,
        overdue: r.dueAt !== null && r.dueAt < now,
        marks: r.marks,
        teacherName: r.teacherName,
        href: `/learn/assignments/${r.id}`,
      });
    }
  }
  if (quizOwners.length && (batchIds.length || ctx.studentIds.length)) {
    const okOwners = new Set(quizOwners.map(ownerKey));
    const rows = await db
      .selectDistinct({
        shareId: contentShares.id,
        itemId: contentItems.id,
        orgId: contentShares.orgId,
        teacherId: contentShares.sharedById,
        title: contentItems.title,
        dueAt: contentShares.dueAt,
        marks: contentShares.marks,
        quizId: quizzes.id,
        teacherName: users.name,
      })
      .from(contentShares)
      .innerJoin(contentItems, eq(contentItems.id, contentShares.contentItemId))
      .innerJoin(quizzes, eq(quizzes.contentItemId, contentItems.id))
      .innerJoin(users, eq(users.id, contentShares.sharedById))
      .where(
        and(
          isNull(contentShares.revokedAt),
          eq(contentItems.type, 'quiz'),
          or(
            batchIds.length ? inArray(contentShares.batchId, batchIds) : sql`false`,
            inArray(contentShares.studentId, ctx.studentIds),
          ),
        ),
      );
    const attempted = rows.length
      ? await db
          .select({ quizId: quizAttempts.quizId })
          .from(quizAttempts)
          .where(
            and(
              inArray(quizAttempts.quizId, rows.map((r) => r.quizId)),
              inArray(quizAttempts.studentId, ctx.studentIds),
              ne(quizAttempts.status, 'in_progress'),
            ),
          )
      : [];
    const doneSet = new Set(attempted.map((a) => a.quizId));
    const seen = new Set<string>();
    for (const r of rows) {
      if (!okOwners.has(ownerKey(r)) || doneSet.has(r.quizId) || seen.has(r.itemId)) continue;
      seen.add(r.itemId);
      out.push({
        id: r.itemId,
        kind: 'quiz',
        title: r.title,
        dueAt: r.dueAt?.toISOString() ?? null,
        overdue: r.dueAt !== null && r.dueAt < now,
        marks: r.marks,
        teacherName: r.teacherName,
        href: `/learn/quizzes/${r.itemId}`,
      });
    }
  }
  return out.sort((a, b) => (a.dueAt ?? '9999').localeCompare(b.dueAt ?? '9999'));
}

// ---------------------------------------------------------------- latest summaries

export interface LatestSummary {
  classId: string;
  title: string;
  tldr: string | null;
  at: string;
  teacherName: string;
}

export async function latestSummaries(ctx: StudentContext, db: Db = getDb()): Promise<LatestSummary[]> {
  const owners = new Set((await portalOwners(ctx, 'summaries')).map(ownerKey));
  const batchIds = allBatchIds(ctx);
  if (owners.size === 0 || batchIds.length === 0) return [];
  const rows = await db
    .selectDistinct({
      classId: classes.id,
      orgId: classes.orgId,
      teacherId: classes.teacherId,
      title: classes.title,
      tldr: classSummaries.tldr,
      at: classSummaries.generatedAt,
      startsAt: classes.startsAt,
      sections: classes.sections,
      teacherName: users.name,
    })
    .from(classSummaries)
    .innerJoin(classes, eq(classes.id, classSummaries.classId))
    .innerJoin(classBatches, eq(classBatches.classId, classes.id))
    .innerJoin(users, eq(users.id, classes.teacherId))
    .where(
      and(
        eq(classSummaries.status, 'ready'),
        eq(classes.status, 'ready'),
        isNotNull(classes.reviewedAt),
        inArray(classBatches.batchId, batchIds),
      ),
    )
    .orderBy(desc(classes.startsAt))
    .limit(20);
  return rows
    .filter((r) => owners.has(ownerKey(r)) && r.sections?.summary !== false)
    .slice(0, 3)
    .map((r) => ({
      classId: r.classId,
      title: r.title,
      tldr: r.tldr,
      at: (r.at ?? r.startsAt).toISOString(),
      teacherName: r.teacherName,
    }));
}

// ---------------------------------------------------------------- marks so far

export interface MarksSoFar {
  earned: number;
  possible: number;
  recent: { id: string; title: string; score: number; maxScore: number; gradedAt: string }[];
}

export async function marksSoFar(ctx: StudentContext, db: Db = getDb()): Promise<MarksSoFar | null> {
  const [asg, quiz] = await Promise.all([portalOwners(ctx, 'assignments'), portalOwners(ctx, 'quizzes')]);
  if (asg.length === 0 && quiz.length === 0) return null;
  const asgOk = new Set(asg.map(ownerKey));
  const quizOk = new Set(quiz.map(ownerKey));
  const rows = await db
    .select({
      id: grades.id,
      orgId: grades.orgId,
      teacherId: grades.teacherId,
      source: grades.source,
      title: grades.title,
      score: grades.score,
      maxScore: grades.maxScore,
      gradedAt: grades.gradedAt,
    })
    .from(grades)
    .where(inArray(grades.studentId, ctx.studentIds))
    .orderBy(desc(grades.gradedAt));
  const visible = rows.filter((r) => {
    if (!r.teacherId) return false;
    const k = ownerKey({ teacherId: r.teacherId, orgId: r.orgId });
    return r.source === 'quiz' || r.source === 'practice' ? quizOk.has(k) : asgOk.has(k);
  });
  const round = (n: number) => Math.round(n * 10) / 10;
  return {
    earned: round(visible.reduce((s, r) => s + r.score, 0)),
    possible: round(visible.reduce((s, r) => s + r.maxScore, 0)),
    recent: visible.slice(0, 3).map((r) => ({
      id: r.id,
      title: r.title,
      score: r.score,
      maxScore: r.maxScore,
      gradedAt: r.gradedAt.toISOString(),
    })),
  };
}

// ---------------------------------------------------------------- batches with teachers (core, always shown)

export interface MyBatch {
  batchId: string;
  name: string;
  orgId: string;
  orgName: string;
  teachers: string[];
  /** The student can't open this teacher's items in /learn (they get emails instead). */
  emailOnly: boolean;
}

export async function myBatches(ctx: StudentContext, db: Db = getDb()): Promise<MyBatch[]> {
  const batchIds = allBatchIds(ctx);
  if (batchIds.length === 0) return [];
  const rows = await db
    .select({
      batchId: batches.id,
      name: batches.name,
      orgId: batches.orgId,
      orgName: organizations.name,
      teacherId: batchTeachers.userId,
      teacherName: users.name,
    })
    .from(batches)
    .innerJoin(organizations, eq(organizations.id, batches.orgId))
    .leftJoin(batchTeachers, eq(batchTeachers.batchId, batches.id))
    .leftJoin(users, eq(users.id, batchTeachers.userId))
    .where(and(inArray(batches.id, batchIds), isNull(batches.archivedAt)))
    .orderBy(asc(organizations.name), asc(batches.name));
  const portal = new Map<string, boolean>();
  for (const t of ctx.teachers) portal.set(ownerKey(t), (await studentFeaturesFor(t)).portal);
  const out = new Map<string, MyBatch>();
  for (const r of rows) {
    const b = out.get(r.batchId) ?? {
      batchId: r.batchId,
      name: r.name,
      orgId: r.orgId,
      orgName: r.orgName,
      teachers: [],
      emailOnly: true,
    };
    if (r.teacherId && r.teacherName) {
      b.teachers.push(r.teacherName);
      if (portal.get(ownerKey({ teacherId: r.teacherId, orgId: r.orgId }))) b.emailOnly = false;
    }
    out.set(r.batchId, b);
  }
  return [...out.values()];
}

/** Student leaves a batch (their enrollment is marked removed; their past work stays with the teacher). */
export async function leaveBatch(ctx: StudentContext, batchId: string, db: Db = getDb()): Promise<{ name: string }> {
  const [row] = await db
    .select({ studentId: enrollments.studentId, name: batches.name })
    .from(enrollments)
    .innerJoin(batches, eq(batches.id, enrollments.batchId))
    .innerJoin(students, eq(students.id, enrollments.studentId))
    .where(
      and(
        eq(enrollments.batchId, batchId),
        inArray(enrollments.studentId, ctx.studentIds),
        eq(enrollments.status, 'active'),
        eq(students.userId, ctx.userId),
      ),
    )
    .limit(1);
  if (!row) throw notFound('Batch');
  await db
    .update(enrollments)
    .set({ status: 'removed', removedAt: new Date() })
    .where(and(eq(enrollments.batchId, batchId), eq(enrollments.studentId, row.studentId)));
  return { name: row.name };
}
