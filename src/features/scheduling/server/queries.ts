import 'server-only';
import { and, asc, eq, gte, ilike, inArray, isNull, lt, or, sql, type SQL } from 'drizzle-orm';
import {
  batches,
  batchTeachers,
  chapters,
  classBatches,
  classes,
  classInvites,
  enrollments,
  students,
  subjects,
  topics,
  users,
  type ClassInviteStatus,
  type ClassRecurrence,
  type ClassStatus,
  type MeetingPlatform,
  type RecordingSource,
} from '@/db/schema';
import type { StudentContext, TeacherContext } from '@/lib/context';
import { getDb, type Db } from '@/lib/db';
import { featureDisabled, notFound } from '@/lib/errors';
import { requireFeature, studentFeaturesFor } from '@/lib/features';
import { classPhase, type ClassPhase } from '../lib/status';

/** A class as every list, calendar and header shows it. */
export interface ClassSummary {
  id: string;
  orgId: string;
  teacherId: string;
  teacherName: string;
  title: string;
  description: string | null;
  status: ClassStatus;
  phase: ClassPhase;
  /** The start time is still ahead ("Start class now" can move it). */
  notStarted: boolean;
  startsAt: Date;
  durationMin: number;
  timeZone: string;
  meetingUrl: string | null;
  meetingPlatform: MeetingPlatform | null;
  recordingSource: RecordingSource | null;
  subject: { id: string; name: string } | null;
  chapter: { id: string; name: string } | null;
  plannedTopics: { id: string; name: string }[];
  batches: { id: string; name: string; color: string }[];
  studentCount: number;
  /** Up to four invitee names (avatars). */
  studentNames: string[];
  seriesId: string | null;
  recurrence: ClassRecurrence | null;
  cancelledAt: Date | null;
  invitesSentAt: Date | null;
  aiContext: string | null;
}

export interface ClassInviteRow {
  studentId: string;
  name: string;
  email: string;
  hasAccount: boolean;
  status: ClassInviteStatus;
  sentAt: Date | null;
  respondedAt: Date | null;
}

export interface ClassDetail extends ClassSummary {
  invites: ClassInviteRow[];
  /** For the viewer: can they edit/cancel/reschedule (teacher host or workspace admin). */
  canManage: boolean;
  /** Student viewer only: their invite status. */
  myRsvp: ClassInviteStatus | null;
}

export type ClassRow = typeof classes.$inferSelect;

export interface ClassListFilter {
  from?: Date;
  to?: Date;
  batchId?: string;
  subjectId?: string;
  chapterId?: string;
  phase?: ClassPhase | 'all';
  q?: string;
  limit?: number;
  /** Default: classes the teacher hosts or co-teaches (via batch). `workspace` = every class (admins only). */
  scope?: 'mine' | 'workspace';
}

// ---------------------------------------------------------------- hydration

export async function hydrateClasses(rows: ClassRow[], db: Db = getDb(), now = new Date()): Promise<ClassSummary[]> {
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const teacherIds = [...new Set(rows.map((r) => r.teacherId))];
  const subjectIds = [...new Set(rows.flatMap((r) => (r.subjectId ? [r.subjectId] : [])))];
  const chapterIds = [...new Set(rows.flatMap((r) => (r.chapterId ? [r.chapterId] : [])))];
  const topicIds = [...new Set(rows.flatMap((r) => r.plannedTopicIds))];

  const [batchRows, teacherRows, subjectRows, chapterRows, topicRows, countRows] = await Promise.all([
    db
      .select({ classId: classBatches.classId, id: batches.id, name: batches.name, color: batches.color })
      .from(classBatches)
      .innerJoin(batches, eq(batches.id, classBatches.batchId))
      .where(inArray(classBatches.classId, ids)),
    db.select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, teacherIds)),
    subjectIds.length
      ? db.select({ id: subjects.id, name: subjects.name }).from(subjects).where(inArray(subjects.id, subjectIds))
      : Promise.resolve([]),
    chapterIds.length
      ? db.select({ id: chapters.id, name: chapters.name }).from(chapters).where(inArray(chapters.id, chapterIds))
      : Promise.resolve([]),
    topicIds.length
      ? db.select({ id: topics.id, name: topics.name }).from(topics).where(inArray(topics.id, topicIds))
      : Promise.resolve([]),
    db
      .select({ classId: classInvites.classId, name: students.name })
      .from(classInvites)
      .innerJoin(students, eq(students.id, classInvites.studentId))
      .where(inArray(classInvites.classId, ids))
      .orderBy(asc(students.name)),
  ]);
  const nameOf = new Map(teacherRows.map((t) => [t.id, t.name]));
  const subjectOf = new Map(subjectRows.map((s) => [s.id, s]));
  const chapterOf = new Map(chapterRows.map((c) => [c.id, c]));
  const topicOf = new Map(topicRows.map((t) => [t.id, t]));
  const namesOf = new Map<string, string[]>();
  for (const r of countRows) {
    const list = namesOf.get(r.classId);
    if (list) list.push(r.name);
    else namesOf.set(r.classId, [r.name]);
  }

  return rows.map((r) => ({
    id: r.id,
    orgId: r.orgId,
    teacherId: r.teacherId,
    teacherName: nameOf.get(r.teacherId) ?? 'Teacher',
    title: r.title,
    description: r.description,
    status: r.status,
    phase: classPhase(r.status, r.startsAt, r.durationMin, now),
    notStarted: r.startsAt.getTime() > now.getTime(),
    startsAt: r.startsAt,
    durationMin: r.durationMin,
    timeZone: r.timeZone,
    meetingUrl: r.meetingUrl,
    meetingPlatform: r.meetingPlatform,
    recordingSource: r.recordingSource,
    subject: r.subjectId ? (subjectOf.get(r.subjectId) ?? null) : null,
    chapter: r.chapterId ? (chapterOf.get(r.chapterId) ?? null) : null,
    plannedTopics: r.plannedTopicIds.flatMap((id) => {
      const t = topicOf.get(id);
      return t ? [t] : [];
    }),
    batches: batchRows
      .filter((b) => b.classId === r.id)
      .map((b) => ({ id: b.id, name: b.name, color: b.color }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    studentCount: namesOf.get(r.id)?.length ?? 0,
    studentNames: (namesOf.get(r.id) ?? []).slice(0, 4),
    seriesId: r.seriesId,
    recurrence: r.recurrence ?? null,
    cancelledAt: r.cancelledAt,
    invitesSentAt: r.invitesSentAt,
    aiContext: r.aiContext,
  }));
}

// ---------------------------------------------------------------- access

/** Batch ids the teacher teaches in their active workspace. */
export async function teacherBatchIds(ctx: Pick<TeacherContext, 'orgId' | 'userId'>, db: Db = getDb()) {
  const rows = await db
    .select({ id: batchTeachers.batchId })
    .from(batchTeachers)
    .where(and(eq(batchTeachers.orgId, ctx.orgId), eq(batchTeachers.userId, ctx.userId)));
  return rows.map((r) => r.id);
}

/** The class row in the teacher's workspace, or NOT_FOUND (also for other tenants). */
export async function loadClassRow(orgId: string, classId: string, db: Db = getDb()): Promise<ClassRow> {
  const [row] = await db
    .select()
    .from(classes)
    .where(and(eq(classes.id, classId), eq(classes.orgId, orgId)))
    .limit(1);
  if (!row) throw notFound('Class');
  return row;
}

export function canManageClass(ctx: TeacherContext, row: Pick<ClassRow, 'teacherId'>): boolean {
  return row.teacherId === ctx.userId || ctx.isOrgAdmin;
}

/** Host, workspace admins and co-teachers of one of the class's batches can see a class. */
export async function assertTeacherCanSee(ctx: TeacherContext, row: ClassRow, db: Db = getDb()): Promise<void> {
  if (canManageClass(ctx, row)) return;
  const mine = await teacherBatchIds(ctx, db);
  if (mine.length) {
    const [hit] = await db
      .select({ id: classBatches.batchId })
      .from(classBatches)
      .where(and(eq(classBatches.classId, row.id), inArray(classBatches.batchId, mine)))
      .limit(1);
    if (hit) return;
  }
  throw notFound('Class');
}

// ---------------------------------------------------------------- teacher queries

function phaseCondition(phase: ClassPhase, now: Date): SQL | undefined {
  const endExpr = sql`${classes.startsAt} + make_interval(mins => ${classes.durationMin})`;
  switch (phase) {
    case 'upcoming':
      return and(eq(classes.status, 'scheduled'), sql`${endExpr} > ${now}`);
    case 'live':
      return inArray(classes.status, ['bot_joining', 'recording', 'processing']);
    case 'to_review':
      return eq(classes.status, 'needs_review');
    case 'cancelled':
      return eq(classes.status, 'cancelled');
    case 'past':
      return or(
        inArray(classes.status, ['ready', 'failed', 'completed']),
        and(eq(classes.status, 'scheduled'), sql`${endExpr} <= ${now}`),
      );
  }
}

/** Classes visible to the teacher in the active workspace. Requires `scheduling`. */
export async function listClasses(ctx: TeacherContext, filter: ClassListFilter = {}): Promise<ClassSummary[]> {
  requireFeature(ctx, 'scheduling');
  const db = getDb();
  const now = new Date();
  const conds: (SQL | undefined)[] = [eq(classes.orgId, ctx.orgId)];
  if (!(filter.scope === 'workspace' && ctx.isOrgAdmin)) {
    const mine = await teacherBatchIds(ctx, db);
    conds.push(
      mine.length
        ? or(
            eq(classes.teacherId, ctx.userId),
            inArray(
              classes.id,
              db
                .select({ id: classBatches.classId })
                .from(classBatches)
                .where(inArray(classBatches.batchId, mine)),
            ),
          )
        : eq(classes.teacherId, ctx.userId),
    );
  }
  if (filter.from) conds.push(gte(classes.startsAt, filter.from));
  if (filter.to) conds.push(lt(classes.startsAt, filter.to));
  if (filter.subjectId) conds.push(eq(classes.subjectId, filter.subjectId));
  if (filter.chapterId) conds.push(eq(classes.chapterId, filter.chapterId));
  if (filter.batchId)
    conds.push(
      inArray(
        classes.id,
        db.select({ id: classBatches.classId }).from(classBatches).where(eq(classBatches.batchId, filter.batchId)),
      ),
    );
  if (filter.phase && filter.phase !== 'all') conds.push(phaseCondition(filter.phase, now));
  if (filter.q?.trim()) conds.push(ilike(classes.title, `%${filter.q.trim().replace(/[%_\\]/g, '\\$&')}%`));

  const rows = await db
    .select()
    .from(classes)
    .where(and(...conds))
    .orderBy(asc(classes.startsAt))
    .limit(Math.min(filter.limit ?? 500, 1000));
  return hydrateClasses(rows, db, now);
}

async function invitesOf(classId: string, db: Db): Promise<ClassInviteRow[]> {
  const rows = await db
    .select({
      studentId: classInvites.studentId,
      name: students.name,
      email: students.email,
      userId: students.userId,
      status: classInvites.status,
      sentAt: classInvites.sentAt,
      respondedAt: classInvites.respondedAt,
    })
    .from(classInvites)
    .innerJoin(students, eq(students.id, classInvites.studentId))
    .where(eq(classInvites.classId, classId))
    .orderBy(asc(students.name));
  return rows.map(({ userId, ...r }) => ({ ...r, hasAccount: userId !== null }));
}

/**
 * One class with invites, for a teacher (host, co-teacher or workspace admin) or a student (invited or enrolled in
 * one of its batches, with `scheduling` on for the class's teacher). Other tenants get NOT_FOUND.
 */
export async function getClass(ctx: TeacherContext | StudentContext, classId: string): Promise<ClassDetail> {
  const db = getDb();
  if (ctx.kind === 'teacher') {
    requireFeature(ctx, 'scheduling');
    const row = await loadClassRow(ctx.orgId, classId, db);
    await assertTeacherCanSee(ctx, row, db);
    const [summary] = await hydrateClasses([row], db);
    if (!summary) throw notFound('Class');
    return { ...summary, invites: await invitesOf(row.id, db), canManage: canManageClass(ctx, row), myRsvp: null };
  }
  const { row, studentId } = await loadStudentClassRow(ctx, classId, db);
  const [summary] = await hydrateClasses([row], db);
  if (!summary) throw notFound('Class');
  const [invite] = await db
    .select({ status: classInvites.status })
    .from(classInvites)
    .where(and(eq(classInvites.classId, row.id), eq(classInvites.studentId, studentId)))
    .limit(1);
  return { ...summary, invites: [], canManage: false, myRsvp: invite?.status ?? null };
}

/** Student access to one class: invited or enrolled in one of its batches, scheduling on for its teacher. */
export async function loadStudentClassRow(ctx: StudentContext, classId: string, db: Db = getDb()) {
  const [row] = await db.select().from(classes).where(eq(classes.id, classId)).limit(1);
  const roster = row ? ctx.rosters.find((r) => r.orgId === row.orgId) : undefined;
  if (!row || !roster) throw notFound('Class');
  const [invited] = await db
    .select({ id: classInvites.classId })
    .from(classInvites)
    .where(and(eq(classInvites.classId, row.id), eq(classInvites.studentId, roster.studentId)))
    .limit(1);
  let allowed = Boolean(invited);
  if (!allowed && roster.batchIds.length) {
    const [viaBatch] = await db
      .select({ id: classBatches.batchId })
      .from(classBatches)
      .where(and(eq(classBatches.classId, row.id), inArray(classBatches.batchId, roster.batchIds)))
      .limit(1);
    allowed = Boolean(viaBatch);
  }
  if (!allowed) throw notFound('Class');
  const side = await studentFeaturesFor({ teacherId: row.teacherId, orgId: row.orgId });
  if (!side.features.has('scheduling')) throw featureDisabled('scheduling');
  return { row, studentId: roster.studentId, studentFeatures: side.features };
}

/** Classes a student can see across workspaces (invited or via batch), only for teachers with scheduling on. */
export async function listStudentClasses(
  ctx: StudentContext,
  filter: { from?: Date; to?: Date; limit?: number } = {},
): Promise<(ClassSummary & { myRsvp: ClassInviteStatus | null })[]> {
  const db = getDb();
  if (ctx.studentIds.length === 0) return [];
  const batchIds = ctx.rosters.flatMap((r) => r.batchIds);
  const visible = or(
    inArray(
      classes.id,
      db.select({ id: classInvites.classId }).from(classInvites).where(inArray(classInvites.studentId, ctx.studentIds)),
    ),
    batchIds.length
      ? inArray(
          classes.id,
          db.select({ id: classBatches.classId }).from(classBatches).where(inArray(classBatches.batchId, batchIds)),
        )
      : undefined,
  );
  const conds: (SQL | undefined)[] = [
    inArray(
      classes.orgId,
      ctx.rosters.map((r) => r.orgId),
    ),
    visible,
  ];
  if (filter.from) conds.push(gte(classes.startsAt, filter.from));
  if (filter.to) conds.push(lt(classes.startsAt, filter.to));
  const rows = await db
    .select()
    .from(classes)
    .where(and(...conds))
    .orderBy(asc(classes.startsAt))
    .limit(Math.min(filter.limit ?? 500, 1000));

  // Only teachers whose student side of scheduling is on.
  const owners = [...new Set(rows.map((r) => `${r.teacherId}|${r.orgId}`))];
  const allowed = new Set<string>();
  await Promise.all(
    owners.map(async (key) => {
      const [teacherId = '', orgId = ''] = key.split('|');
      const side = await studentFeaturesFor({ teacherId, orgId });
      if (side.features.has('scheduling')) allowed.add(key);
    }),
  );
  const shown = rows.filter((r) => allowed.has(`${r.teacherId}|${r.orgId}`));
  const hydrated = await hydrateClasses(shown, db);
  const rsvps = shown.length
    ? await db
        .select({ classId: classInvites.classId, status: classInvites.status })
        .from(classInvites)
        .where(
          and(
            inArray(
              classInvites.classId,
              shown.map((r) => r.id),
            ),
            inArray(classInvites.studentId, ctx.studentIds),
          ),
        )
    : [];
  const rsvpOf = new Map(rsvps.map((r) => [r.classId, r.status]));
  return hydrated.map((c) => ({ ...c, myRsvp: rsvpOf.get(c.id) ?? null }));
}

/** Active students of the given batches (roster ids), in the workspace. */
export async function studentsOfBatches(orgId: string, batchIds: readonly string[], db: Db = getDb()) {
  if (batchIds.length === 0) return [];
  const rows = await db
    .select({ id: enrollments.studentId })
    .from(enrollments)
    .innerJoin(students, eq(students.id, enrollments.studentId))
    .where(
      and(
        eq(enrollments.orgId, orgId),
        inArray(enrollments.batchId, [...batchIds]),
        eq(enrollments.status, 'active'),
        isNull(students.archivedAt),
      ),
    );
  return [...new Set(rows.map((r) => r.id))];
}

/** Batches and students of the workspace, for the schedule form. */
export async function scheduleFormOptions(ctx: TeacherContext) {
  requireFeature(ctx, 'scheduling');
  const db = getDb();
  const [batchRows, studentRows, memberRows] = await Promise.all([
    db
      .select({ id: batches.id, name: batches.name, color: batches.color })
      .from(batches)
      .where(and(eq(batches.orgId, ctx.orgId), isNull(batches.archivedAt)))
      .orderBy(asc(batches.name)),
    db
      .select({ id: students.id, name: students.name, email: students.email })
      .from(students)
      .where(and(eq(students.orgId, ctx.orgId), isNull(students.archivedAt)))
      .orderBy(asc(students.name)),
    db
      .select({ batchId: enrollments.batchId, studentId: enrollments.studentId })
      .from(enrollments)
      .where(and(eq(enrollments.orgId, ctx.orgId), eq(enrollments.status, 'active'))),
  ]);
  const mine = new Set(await teacherBatchIds(ctx, db));
  return {
    batches: batchRows
      .map((b) => ({ ...b, mine: mine.has(b.id), studentIds: memberRows.filter((m) => m.batchId === b.id).map((m) => m.studentId) }))
      .sort((a, b) => Number(b.mine) - Number(a.mine) || a.name.localeCompare(b.name)),
    students: studentRows,
  };
}

export type ScheduleFormOptions = Awaited<ReturnType<typeof scheduleFormOptions>>;

/** Most recent first, for "Past classes". */
export function sortPast(list: ClassSummary[]) {
  return [...list].sort((a, b) => b.startsAt.getTime() - a.startsAt.getTime());
}

