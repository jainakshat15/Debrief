import 'server-only';
import { and, eq, gte, inArray, isNull, lt, ne, notInArray } from 'drizzle-orm';
import {
  batches,
  chapters,
  classBatches,
  classes,
  classInvites,
  students,
  subjects,
  topics,
} from '@/db/schema';
import type { StudentContext, TeacherContext } from '@/lib/context';
import { getDb, withTransaction, type Db, type Tx } from '@/lib/db';
import { addDays, formatDateTime } from '@/lib/dates';
import { getEnv } from '@/lib/env';
import { conflict, forbidden, validation } from '@/lib/errors';
import { isEnabled, requireFeature } from '@/lib/features';
import { enqueue, sendEmailJob } from '@/lib/jobs';
import { notify } from '@/lib/notifications';
import { recallEnabled } from '@/lib/recall';
import { detectMeetingPlatform, isSupportedMeetingUrl } from '@/lib/recall/meeting-url';
import { track } from '@/lib/usage';
import { clashesFor, hasBlockingClash, type Clash, type Slot } from '../lib/clash';
import { expandWeekly, MAX_OCCURRENCES, wallClock } from '../lib/recurrence';
import type {
  CancelClassInput,
  ClashCheckInput,
  CreateClassInput,
  RescheduleClassInput,
  RsvpInput,
  StartClassNowInput,
  UpdateClassInput,
} from '../schemas';
import {
  cancelClassSchema,
  clashCheckSchema,
  createClassSchema,
  inviteMoreSchema,
  rescheduleClassSchema,
  rsvpSchema,
  startClassNowSchema,
  updateClassSchema,
} from '../schemas';
import { enqueueClassJobs, userIdsOfStudents } from './jobs';
import { canManageClass, loadClassRow, loadStudentClassRow, studentsOfBatches, type ClassRow } from './queries';

// ---------------------------------------------------------------- helpers

function appUrl(path: string) {
  return `${getEnv().appUrl.replace(/\/$/, '')}${path}`;
}

export async function assertBatchesInOrg(orgId: string, batchIds: readonly string[], db: Db) {
  if (batchIds.length === 0) return [];
  const rows = await db
    .select({ id: batches.id, name: batches.name })
    .from(batches)
    .where(and(eq(batches.orgId, orgId), inArray(batches.id, [...batchIds]), isNull(batches.archivedAt)));
  if (rows.length !== new Set(batchIds).size) throw validation({ batchIds: ['Pick batches from this workspace.'] });
  return rows;
}

export async function assertStudentsInOrg(orgId: string, studentIds: readonly string[], db: Db) {
  if (studentIds.length === 0) return;
  const rows = await db
    .select({ id: students.id })
    .from(students)
    .where(and(eq(students.orgId, orgId), inArray(students.id, [...studentIds])));
  if (rows.length !== new Set(studentIds).size) throw validation({ studentIds: ['Pick students from this workspace.'] });
}

/** Subject/chapter/topics must belong to the workspace; dropped silently when `syllabus` is off. */
export async function resolveSyllabus(
  ctx: TeacherContext,
  input: { subjectId?: string | null; chapterId?: string | null; topicIds: string[] },
  db: Db,
) {
  if (!isEnabled(ctx, 'syllabus')) return { subjectId: null, chapterId: null, topicIds: [] as string[] };
  let subjectId = input.subjectId ?? null;
  const chapterId = input.chapterId ?? null;
  if (subjectId) {
    const [s] = await db
      .select({ id: subjects.id })
      .from(subjects)
      .where(and(eq(subjects.id, subjectId), eq(subjects.orgId, ctx.orgId)))
      .limit(1);
    if (!s) throw validation({ subjectId: ['Pick a subject from your syllabus.'] });
  }
  if (chapterId) {
    const [c] = await db
      .select({ id: chapters.id, subjectId: chapters.subjectId })
      .from(chapters)
      .where(and(eq(chapters.id, chapterId), eq(chapters.orgId, ctx.orgId)))
      .limit(1);
    if (!c || (subjectId && c.subjectId !== subjectId)) throw validation({ chapterId: ['Pick a chapter of this subject.'] });
    subjectId = c.subjectId;
  }
  const topicIds = [...new Set(input.topicIds)];
  if (topicIds.length) {
    if (!chapterId) throw validation({ topicIds: ['Pick a chapter first.'] });
    const rows = await db
      .select({ id: topics.id })
      .from(topics)
      .where(and(eq(topics.orgId, ctx.orgId), eq(topics.chapterId, chapterId), inArray(topics.id, topicIds)));
    if (rows.length !== topicIds.length) throw validation({ topicIds: ['Pick topics of this chapter.'] });
  }
  return { subjectId, chapterId, topicIds };
}

/** Existing classes (as slots) that overlap the window, for clash checks. */
export async function slotsBetween(orgId: string, from: Date, to: Date, excludeIds: readonly string[], db: Db): Promise<Slot[]> {
  const rows = await db
    .select({
      id: classes.id,
      title: classes.title,
      startsAt: classes.startsAt,
      durationMin: classes.durationMin,
      teacherId: classes.teacherId,
    })
    .from(classes)
    .where(
      and(
        eq(classes.orgId, orgId),
        ne(classes.status, 'cancelled'),
        gte(classes.startsAt, addDays(from, -1)),
        lt(classes.startsAt, to),
        excludeIds.length ? notInArray(classes.id, [...excludeIds]) : undefined,
      ),
    );
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const [cb, ci] = await Promise.all([
    db.select().from(classBatches).where(inArray(classBatches.classId, ids)),
    db
      .select({ classId: classInvites.classId, studentId: classInvites.studentId })
      .from(classInvites)
      .where(inArray(classInvites.classId, ids)),
  ]);
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    start: r.startsAt,
    durationMin: r.durationMin,
    teacherId: r.teacherId,
    batchIds: cb.filter((b) => b.classId === r.id).map((b) => b.batchId),
    studentIds: ci.filter((i) => i.classId === r.id).map((i) => i.studentId),
  }));
}

export interface OccurrenceCheck {
  date: string;
  time: string;
  startsAt: Date;
  clashes: Clash[];
}

/** Occurrences (one, or a weekly series) of a timing in the teacher's zone. */
function occurrencesOf(
  input: { date: string; time: string; repeat: boolean; recurrence?: { weekdays: number[]; until: string } },
  timeZone: string,
) {
  if (!input.repeat || !input.recurrence) return expandWeekly({ startDate: input.date, time: input.time, weekdays: [], until: input.date, timeZone });
  if (input.recurrence.until < input.date) throw validation({ 'recurrence.until': ['The end date must be after the first class.'] });
  const list = expandWeekly({
    startDate: input.date,
    time: input.time,
    weekdays: input.recurrence.weekdays,
    until: input.recurrence.until,
    timeZone,
    max: MAX_OCCURRENCES + 1,
  });
  if (list.length > MAX_OCCURRENCES) throw validation({ 'recurrence.until': [`At most ${MAX_OCCURRENCES} classes in one series. Pick an earlier end date.`] });
  if (list.length === 0) throw validation({ 'recurrence.weekdays': ['No class falls on these days before the end date.'] });
  return list;
}

/** Clash check for a planned timing (used live by the schedule form and by the planner). */
export async function checkClashes(
  ctx: TeacherContext,
  raw: ClashCheckInput,
  /** Whose timetable to check and the zone of date/time (default: the caller's) — e.g. an admin moving a colleague's class. */
  as: { teacherId?: string; timeZone?: string } = {},
): Promise<OccurrenceCheck[]> {
  requireFeature(ctx, 'scheduling');
  const input = clashCheckSchema.parse(raw);
  const db = getDb();
  const occ = occurrencesOf(input, as.timeZone ?? ctx.timeZone);
  const studentIds = [...new Set([...input.studentIds, ...(await studentsOfBatches(ctx.orgId, input.batchIds, db))])];
  const first = occ[0];
  const last = occ[occ.length - 1];
  if (!first || !last) return [];
  const existing = await slotsBetween(
    ctx.orgId,
    first.startsAt,
    new Date(last.startsAt.getTime() + input.durationMin * 60_000),
    input.excludeClassId ? [input.excludeClassId] : [],
    db,
  );
  const names = await batchNameMap(ctx.orgId, db);
  return occ.map((o) => ({
    date: o.date,
    time: input.time,
    startsAt: o.startsAt,
    clashes: clashesFor(
      { id: '_new', title: '', start: o.startsAt, durationMin: input.durationMin, teacherId: as.teacherId ?? ctx.userId, batchIds: input.batchIds, studentIds },
      existing,
      names,
    ),
  }));
}

export async function batchNameMap(orgId: string, db: Db = getDb()) {
  const rows = await db.select({ id: batches.id, name: batches.name }).from(batches).where(eq(batches.orgId, orgId));
  return new Map(rows.map((r) => [r.id, r.name]));
}

function clashError(checks: OccurrenceCheck[], timeZone: string) {
  const bad = checks.filter((c) => hasBlockingClash(c.clashes));
  const first = bad[0];
  const msg = first?.clashes.find((c) => c.severity === 'block')?.message ?? 'This time clashes with another class.';
  return conflict(
    bad.length > 1
      ? `${bad.length} of these classes clash with other classes (first: ${formatDateTime(first?.startsAt ?? new Date(), { timeZone })}). ${msg}`
      : msg,
  );
}

// ---------------------------------------------------------------- invites

interface InviteFanout {
  classIds: string[];
  studentIds: string[];
  orgId: string;
  teacherId: string;
  title: string;
  firstStart: Date;
  timeZone: string;
  count: number;
  kind: 'invite' | 'rescheduled' | 'cancelled' | 'started';
  db?: Db;
}

/** In-app notification (account holders) + email (everyone). Idempotent per class, student and kind. */
async function fanOut(f: InviteFanout) {
  if (f.studentIds.length === 0 || !f.classIds[0]) return { notified: 0, emailed: 0 };
  const db = f.db ?? getDb();
  const when = formatDateTime(f.firstStart, { timeZone: f.timeZone });
  const series = f.count > 1 ? ` (${f.count} classes)` : '';
  const title =
    f.kind === 'invite'
      ? `You're invited: ${f.title}${series}`
      : f.kind === 'rescheduled'
        ? `Class moved: ${f.title}`
        : f.kind === 'started'
          ? `Class starting now: ${f.title}`
          : `Class cancelled: ${f.title}${series}`;
  const body =
    f.kind === 'cancelled'
      ? `It was planned for ${when}.`
      : f.kind === 'started'
        ? 'Your teacher started the class early. Open it to join.'
        : `${when} (${f.timeZone})`;
  const href = `/learn/classes/${f.classIds[0]}`;
  const rows = await db
    .select({ id: students.id, email: students.email, userId: students.userId })
    .from(students)
    .where(and(eq(students.orgId, f.orgId), inArray(students.id, f.studentIds)));
  const accountIds = rows.flatMap((r) => (r.userId ? [r.userId] : []));
  const inApp = await notify({
    feature: 'scheduling',
    type: `scheduling.${f.kind}`,
    orgId: f.orgId,
    teacherId: f.teacherId,
    audience: 'student',
    userIds: accountIds,
    title,
    body,
    href,
    data: { classIds: f.classIds },
  });
  // Calendar-style email to everyone on the roster (people without an account too); part of scheduling itself.
  let emailed = 0;
  for (const r of rows) {
    await enqueue(
      sendEmailJob,
      {
        to: [r.email],
        template: 'notification',
        data: { title, body, actionLabel: 'Open class', url: appUrl(href) },
        idempotencyKey: `scheduling.${f.kind}:${f.classIds[0]}:${f.firstStart.getTime()}:${r.id}`,
      },
      {
        dedupeKey: `scheduling.${f.kind}:${f.classIds[0]}:${f.firstStart.getTime()}:${r.id}`,
        orgId: f.orgId,
        teacherId: f.teacherId,
        db,
      },
    );
    emailed++;
  }
  return { notified: inApp.delivered, emailed };
}

// ---------------------------------------------------------------- create

export interface PreparedClass {
  input: ReturnType<typeof createClassSchema.parse>;
  batchIds: string[];
  invitees: string[];
  syllabus: { subjectId: string | null; chapterId: string | null; topicIds: string[] };
  occurrences: { date: string; startsAt: Date }[];
  warnings: string[];
}

/**
 * Validates a class (or weekly series) and checks clashes, without writing. Throws VALIDATION / CONFLICT.
 * `createClass` = prepare → insert (one transaction) → invite. The planner prepares many rows, then inserts them
 * all in one transaction with `insertPreparedClasses`.
 */
export async function prepareClass(ctx: TeacherContext, raw: CreateClassInput): Promise<PreparedClass> {
  requireFeature(ctx, 'scheduling');
  const input = createClassSchema.parse(raw);
  const db = getDb();
  const batchRows = await assertBatchesInOrg(ctx.orgId, input.batchIds, db);
  await assertStudentsInOrg(ctx.orgId, [...input.studentIds, ...input.excludedStudentIds], db);
  const syllabus = await resolveSyllabus(ctx, input, db);
  const fromBatches = await studentsOfBatches(ctx.orgId, input.batchIds, db);
  const excluded = new Set(input.excludedStudentIds);
  const invitees = [...new Set([...fromBatches, ...input.studentIds])].filter((id) => !excluded.has(id));
  if (invitees.length === 0 && batchRows.length === 0)
    throw validation({ batchIds: ['Pick a batch or at least one student to invite.'] });

  const occurrences = occurrencesOf(input, ctx.timeZone);
  const first = occurrences[0];
  if (!first) throw validation({ date: ['Pick a date.'] });
  if (first.startsAt.getTime() < Date.now() - 5 * 60_000) throw validation({ date: ['Pick a time in the future.'] });

  const checks = await checkClashes(ctx, {
    date: input.date,
    time: input.time,
    durationMin: input.durationMin,
    batchIds: input.batchIds,
    studentIds: invitees,
    repeat: input.repeat,
    recurrence: input.recurrence,
  });
  if (!input.allowClashes && checks.some((c) => hasBlockingClash(c.clashes))) throw clashError(checks, ctx.timeZone);
  const warnings = [...new Set(checks.flatMap((c) => c.clashes.map((x) => x.message)))];
  return { input, batchIds: batchRows.map((b) => b.id), invitees, syllabus, occurrences, warnings };
}

/** Inserts prepared classes (rows, batches, invites, jobs) inside the caller's transaction. */
export async function insertPreparedClasses(
  tx: Tx,
  ctx: TeacherContext,
  p: PreparedClass,
  extra: { planItemId?: string } = {},
) {
  const { input } = p;
  const meetingUrl = input.meetingUrl ? input.meetingUrl : null;
  const now = new Date();
  const inserted = await tx
    .insert(classes)
    .values(
      p.occurrences.map((o) => ({
        orgId: ctx.orgId,
        teacherId: ctx.userId,
        title: input.title,
        description: input.description || null,
        startsAt: o.startsAt,
        durationMin: input.durationMin,
        timeZone: ctx.timeZone,
        meetingUrl,
        meetingPlatform: meetingUrl ? detectMeetingPlatform(meetingUrl) : null,
        recordingSource: meetingUrl && recallEnabled() ? ('bot' as const) : null,
        subjectId: p.syllabus.subjectId,
        chapterId: p.syllabus.chapterId,
        plannedTopicIds: p.syllabus.topicIds,
        aiContext: input.aiContext || null,
        invitesSentAt: input.sendInvites && p.invitees.length ? now : null,
        planItemId: extra.planItemId ?? null,
        recurrence:
          input.repeat && input.recurrence && p.occurrences.length > 1
            ? { freq: 'weekly' as const, ...input.recurrence }
            : null,
      })),
    )
    .returning();
  const seriesId = inserted.length > 1 ? (inserted[0]?.id ?? null) : null;
  if (seriesId)
    await tx
      .update(classes)
      .set({ seriesId })
      .where(inArray(classes.id, inserted.map((r) => r.id)));
  if (p.batchIds.length)
    await tx
      .insert(classBatches)
      .values(inserted.flatMap((c) => p.batchIds.map((batchId) => ({ classId: c.id, batchId, orgId: ctx.orgId }))));
  if (p.invitees.length)
    await tx.insert(classInvites).values(
      inserted.flatMap((c) =>
        p.invitees.map((studentId) => ({
          classId: c.id,
          studentId,
          orgId: ctx.orgId,
          sentAt: input.sendInvites ? now : null,
        })),
      ),
    );
  await enqueueClassJobs(inserted, tx);
  return { rows: inserted, seriesId };
}

/**
 * Keeps the recording bot in step with the class (schedule, move or remove it). Scheduling doesn't depend on
 * `recording`, so the job is referenced by name. New classes only queue it when recording is on for the teacher;
 * a change (reschedule, cancel, new link) always does — the job removes a bot that is no longer wanted even when
 * recording is off. The job runs as the class's teacher (not the admin editing it). `recording.reconcile` also
 * catches anything missed here.
 */
async function syncRecordingBots(
  ctx: TeacherContext,
  rows: readonly { id: string; orgId: string; teacherId: string }[],
  reason: 'created' | 'changed',
): Promise<void> {
  if (reason === 'created' && !(recallEnabled() && isEnabled(ctx, 'recording'))) return;
  for (const r of rows) {
    await enqueue('recording.schedule-bot', { classId: r.id }, { orgId: r.orgId, teacherId: r.teacherId });
  }
}

/** After commit: invites (in-app + email), the recording bot and usage. */
export async function announcePreparedClasses(ctx: TeacherContext, p: PreparedClass, classIds: string[]) {
  const first = p.occurrences[0];
  if (p.input.sendInvites && first)
    await fanOut({
      classIds,
      studentIds: p.invitees,
      orgId: ctx.orgId,
      teacherId: ctx.userId,
      title: p.input.title,
      firstStart: first.startsAt,
      timeZone: ctx.timeZone,
      count: classIds.length,
      kind: 'invite',
    });
  await syncRecordingBots(
    ctx,
    classIds.map((id) => ({ id, orgId: ctx.orgId, teacherId: ctx.userId })),
    'created',
  );
  await track(ctx, 'scheduling.class_scheduled', {
    count: classIds.length,
    invited: p.invitees.length,
    recurring: classIds.length > 1,
  });
}

export interface CreateClassResult {
  classIds: string[];
  seriesId: string | null;
  invited: number;
  warnings: string[];
}

/** Schedules one class or a weekly series, invites students, queues reminders. */
export async function createClass(ctx: TeacherContext, raw: CreateClassInput): Promise<CreateClassResult> {
  const prepared = await prepareClass(ctx, raw);
  const result = await withTransaction((tx) => insertPreparedClasses(tx, ctx, prepared));
  const classIds = result.rows.map((r) => r.id);
  await announcePreparedClasses(ctx, prepared, classIds);
  return { classIds, seriesId: result.seriesId, invited: prepared.invitees.length, warnings: prepared.warnings };
}

// ---------------------------------------------------------------- manage

async function loadManageable(ctx: TeacherContext, classId: string, db: Db = getDb()): Promise<ClassRow> {
  requireFeature(ctx, 'scheduling');
  const row = await loadClassRow(ctx.orgId, classId, db);
  if (!canManageClass(ctx, row)) throw forbidden('Only the teacher of this class can change it.');
  return row;
}

async function inviteeIds(classId: string, db: Db) {
  const rows = await db.select({ id: classInvites.studentId }).from(classInvites).where(eq(classInvites.classId, classId));
  return rows.map((r) => r.id);
}

export async function updateClass(ctx: TeacherContext, raw: UpdateClassInput) {
  const input = updateClassSchema.parse(raw);
  const db = getDb();
  const row = await loadManageable(ctx, input.classId, db);
  const syllabus = await resolveSyllabus(ctx, input, db);
  const meetingUrl = input.meetingUrl ? input.meetingUrl : null;
  await db
    .update(classes)
    .set({
      title: input.title,
      description: input.description || null,
      meetingUrl,
      meetingPlatform: meetingUrl ? detectMeetingPlatform(meetingUrl) : null,
      aiContext: input.aiContext || null,
      ...(isEnabled(ctx, 'syllabus')
        ? { subjectId: syllabus.subjectId, chapterId: syllabus.chapterId, plannedTopicIds: syllabus.topicIds }
        : {}),
    })
    .where(and(eq(classes.id, row.id), eq(classes.orgId, ctx.orgId)));
  if (meetingUrl !== row.meetingUrl) await syncRecordingBots(ctx, [row], 'changed');
  await track(ctx, 'scheduling.class_updated');
  return { classId: row.id };
}

/**
 * Moves an upcoming class. `date`/`time` are in the class's zone (the class page) unless `options.timeZone` says
 * otherwise (the assistant speaks the teacher's zone).
 */
export async function rescheduleClass(ctx: TeacherContext, raw: RescheduleClassInput, options: { timeZone?: string } = {}) {
  const input = rescheduleClassSchema.parse(raw);
  const db = getDb();
  const row = await loadManageable(ctx, input.classId, db);
  if (row.status !== 'scheduled') throw conflict('Only upcoming classes can be moved.');
  const startsAt = occurrencesOf({ ...input, repeat: false }, options.timeZone ?? row.timeZone)[0]?.startsAt;
  if (!startsAt) throw validation({ date: ['Pick a date.'] });
  if (startsAt.getTime() < Date.now() - 5 * 60_000) throw validation({ date: ['Pick a time in the future.'] });
  const [batchRows, invitees] = await Promise.all([
    db.select({ id: classBatches.batchId }).from(classBatches).where(eq(classBatches.classId, row.id)),
    inviteeIds(row.id, db),
  ]);
  const wall = wallClock(startsAt, row.timeZone);
  const checks = await checkClashes(
    ctx,
    {
      date: wall.date,
      time: wall.time,
      durationMin: input.durationMin,
      batchIds: batchRows.map((b) => b.id),
      studentIds: invitees,
      excludeClassId: row.id,
    },
    // The class's teacher's timetable (an admin may be moving a colleague's class).
    { teacherId: row.teacherId, timeZone: row.timeZone },
  );
  if (!input.allowClashes && checks.some((c) => hasBlockingClash(c.clashes))) throw clashError(checks, row.timeZone);
  const updated = await withTransaction(async (tx) => {
    const [u] = await tx
      .update(classes)
      .set({ startsAt, durationMin: input.durationMin })
      .where(and(eq(classes.id, row.id), eq(classes.orgId, ctx.orgId), eq(classes.status, 'scheduled')))
      .returning();
    if (!u) throw conflict('The class changed at the same time. Reload and try again.');
    await tx.update(classInvites).set({ status: 'pending', respondedAt: null }).where(eq(classInvites.classId, row.id));
    await enqueueClassJobs([u], tx);
    return u;
  });
  if (input.notifyStudents)
    await fanOut({
      classIds: [row.id],
      studentIds: invitees,
      orgId: ctx.orgId,
      teacherId: row.teacherId,
      title: row.title,
      firstStart: updated.startsAt,
      timeZone: row.timeZone,
      count: 1,
      kind: 'rescheduled',
    });
  await syncRecordingBots(ctx, [row], 'changed');
  await track(ctx, 'scheduling.class_rescheduled');
  return { classId: row.id, startsAt: updated.startsAt };
}

export interface StartClassNowResult {
  classId: string;
  startsAt: Date;
  /** The recording bot was asked to join now (recording on, a link a bot can join, recorded by the bot). */
  botRequested: boolean;
  notified: number;
}

/**
 * "Start class now": moves an upcoming class's start to now (same length), keeps it `scheduled` (the recording bot's
 * webhooks move it through `CLASS_TRANSITIONS` as usual), re-queues its jobs (reminders for the old time go stale;
 * auto-complete follows the new end), asks the recording bot to join now through the usual `recording.schedule-bot`
 * job, and tells the invited students it's starting.
 */
export async function startClassNow(ctx: TeacherContext, raw: StartClassNowInput): Promise<StartClassNowResult> {
  const input = startClassNowSchema.parse(raw);
  const db = getDb();
  const row = await loadManageable(ctx, input.classId, db);
  if (row.status !== 'scheduled') throw conflict('Only an upcoming class can be started.');
  const now = new Date();
  if (row.startsAt.getTime() <= now.getTime()) throw conflict('This class has already started.');
  const updated = await withTransaction(async (tx) => {
    const [u] = await tx
      .update(classes)
      .set({ startsAt: now })
      .where(and(eq(classes.id, row.id), eq(classes.orgId, ctx.orgId), eq(classes.status, 'scheduled')))
      .returning();
    if (!u) throw conflict('The class changed at the same time. Reload and try again.');
    await enqueueClassJobs([u], tx);
    return u;
  });
  let notified = 0;
  if (input.notifyStudents) {
    const r = await fanOut({
      classIds: [row.id],
      studentIds: await inviteeIds(row.id, db),
      orgId: ctx.orgId,
      teacherId: row.teacherId,
      title: row.title,
      firstStart: updated.startsAt,
      timeZone: row.timeZone,
      count: 1,
      kind: 'started',
    });
    notified = r.notified;
  }
  await syncRecordingBots(ctx, [row], 'changed');
  const botRequested =
    recallEnabled() &&
    isEnabled(ctx, 'recording') &&
    row.recordingSource === 'bot' &&
    Boolean(row.meetingUrl && isSupportedMeetingUrl(row.meetingUrl));
  await track(ctx, 'scheduling.class_started_early', { botRequested });
  return { classId: row.id, startsAt: updated.startsAt, botRequested, notified };
}

export async function cancelClass(ctx: TeacherContext, raw: CancelClassInput) {
  const input = cancelClassSchema.parse(raw);
  const db = getDb();
  const row = await loadManageable(ctx, input.classId, db);
  if (row.status !== 'scheduled') throw conflict('Only upcoming classes can be cancelled.');
  const targets =
    input.scope === 'following' && row.seriesId
      ? await db
          .select()
          .from(classes)
          .where(
            and(
              eq(classes.orgId, ctx.orgId),
              eq(classes.seriesId, row.seriesId),
              eq(classes.status, 'scheduled'),
              gte(classes.startsAt, row.startsAt),
            ),
          )
      : [row];
  const ids = targets.map((t) => t.id);
  const now = new Date();
  await db
    .update(classes)
    .set({ status: 'cancelled', cancelledAt: now, failureReason: input.reason || null })
    .where(and(inArray(classes.id, ids), eq(classes.orgId, ctx.orgId), eq(classes.status, 'scheduled')));
  if (input.notifyStudents)
    await fanOut({
      classIds: ids,
      studentIds: await inviteeIds(row.id, db),
      orgId: ctx.orgId,
      teacherId: row.teacherId,
      title: row.title,
      firstStart: row.startsAt,
      timeZone: row.timeZone,
      count: ids.length,
      kind: 'cancelled',
    });
  await syncRecordingBots(ctx, targets, 'changed');
  await track(ctx, 'scheduling.class_cancelled', { count: ids.length });
  return { cancelled: ids.length };
}

export async function inviteMore(ctx: TeacherContext, raw: { classId: string; studentIds: string[] }) {
  const input = inviteMoreSchema.parse(raw);
  const db = getDb();
  const row = await loadManageable(ctx, input.classId, db);
  if (row.status !== 'scheduled') throw conflict('You can invite students to upcoming classes only.');
  await assertStudentsInOrg(ctx.orgId, input.studentIds, db);
  const existing = new Set(await inviteeIds(row.id, db));
  const fresh = [...new Set(input.studentIds)].filter((id) => !existing.has(id));
  if (fresh.length === 0) return { invited: 0 };
  const now = new Date();
  await db.insert(classInvites).values(fresh.map((studentId) => ({ classId: row.id, studentId, orgId: ctx.orgId, sentAt: now })));
  await db.update(classes).set({ invitesSentAt: row.invitesSentAt ?? now }).where(eq(classes.id, row.id));
  await fanOut({
    classIds: [row.id],
    studentIds: fresh,
    orgId: ctx.orgId,
    teacherId: row.teacherId,
    title: row.title,
    firstStart: row.startsAt,
    timeZone: row.timeZone,
    count: 1,
    kind: 'invite',
  });
  await track(ctx, 'scheduling.students_invited', { count: fresh.length });
  return { invited: fresh.length };
}

/** Student RSVP ("Going" / "Can't make it"). Creates the invite row for batch members who weren't invited yet. */
export async function respondToInvite(ctx: StudentContext, raw: RsvpInput) {
  const input = rsvpSchema.parse(raw);
  const db = getDb();
  const { row, studentId } = await loadStudentClassRow(ctx, input.classId, db);
  if (row.status !== 'scheduled') throw conflict('This class is no longer upcoming.');
  const now = new Date();
  await db
    .insert(classInvites)
    .values({ classId: row.id, studentId, orgId: row.orgId, status: input.response, respondedAt: now })
    .onConflictDoUpdate({
      target: [classInvites.classId, classInvites.studentId],
      set: { status: input.response, respondedAt: now },
    });
  await track(ctx, 'scheduling.rsvp', { response: input.response });
  return { status: input.response };
}

export { userIdsOfStudents };
