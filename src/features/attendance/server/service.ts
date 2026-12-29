import 'server-only';
import { and, asc, eq, inArray, ne } from 'drizzle-orm';
import {
  attendance,
  batches,
  batchTeachers,
  classBatches,
  classes,
  enrollments,
  participants,
  type AttendanceStatus,
} from '@/db/schema';
import { classBatchIds, currentRecording, loadStudentClass, loadTeacherClass } from '@/features/recording';
import type { StudentContext, TeacherContext } from '@/lib/context';
import { getDb, inOrg } from '@/lib/db';
import { AppError, notFound } from '@/lib/errors';
import { requireFeature, studentFeaturesFor } from '@/lib/features/engine';
import { deliverToStudents } from '@/features/student_portal';
import { track } from '@/lib/usage';
import { classRoster, computeAttendance } from './compute';
import { attendanceRate, type RateCounts } from './matching';

export interface AttendanceRowView {
  studentId: string;
  /** False when nobody has taken attendance for this student yet (no recording, or an upload). */
  taken: boolean;
  name: string;
  batches: string[];
  status: AttendanceStatus;
  aiStatus: AttendanceStatus;
  source: 'ai' | 'teacher';
  joinedAt: string | null;
  lateByMin: number | null;
  minutes: number;
  talkSec: number;
  spoke: boolean;
  leftEarly: boolean;
  note: string | null;
  /** Attendance rate of this student over the teacher's classes in this workspace. */
  overallRate: number | null;
}

export interface UnmatchedParticipant {
  participantId: string;
  name: string;
  suggestedStudentId: string | null;
  confidence: number | null;
}

export interface TeacherAttendanceData {
  classId: string;
  classTitle: string;
  meetingPlatform: string | null;
  durationMin: number;
  hasRecording: boolean;
  fromUpload: boolean;
  rows: AttendanceRowView[];
  counts: RateCounts & { total: number; attended: number; rate: number };
  unmatched: UnmatchedParticipant[];
  roster: { studentId: string; name: string }[];
  editedCount: number;
}

function countOf(rows: readonly { status: AttendanceStatus }[]): RateCounts {
  const c: RateCounts = { present: 0, late: 0, absent: 0, excused: 0 };
  for (const r of rows) c[r.status] += 1;
  return c;
}

/** Overall attendance rate per student across the classes of `teacherId` in `orgId`. */
async function overallRates(orgId: string, teacherId: string, studentIds: readonly string[]) {
  if (studentIds.length === 0) return new Map<string, number>();
  const rows = await getDb()
    .select({ studentId: attendance.studentId, status: attendance.status })
    .from(attendance)
    .innerJoin(classes, eq(classes.id, attendance.classId))
    .where(and(eq(attendance.orgId, orgId), eq(classes.teacherId, teacherId), inArray(attendance.studentId, [...studentIds])));
  const map = new Map<string, number>();
  for (const id of studentIds) {
    const mine = rows.filter((r) => r.studentId === id);
    if (mine.length) map.set(id, attendanceRate(countOf(mine)).rate);
  }
  return map;
}

export async function getTeacherAttendance(ctx: TeacherContext, classId: string): Promise<TeacherAttendanceData> {
  requireFeature(ctx, 'attendance');
  const cls = await loadTeacherClass(ctx, classId);
  const db = getDb();
  const rec = await currentRecording(cls.orgId, cls.id);
  const roster = await classRoster(cls.id, cls.orgId);
  const records = await db.select().from(attendance).where(inOrg(attendance, ctx.orgId, eq(attendance.classId, cls.id)));
  const batchIds = await classBatchIds(cls.id);
  const batchRows = batchIds.length
    ? await db
        .select({ studentId: enrollments.studentId, batchName: batches.name })
        .from(enrollments)
        .innerJoin(batches, eq(batches.id, enrollments.batchId))
        .where(and(inArray(enrollments.batchId, batchIds), eq(enrollments.status, 'active')))
    : [];
  const rates = await overallRates(ctx.orgId, cls.teacherId, roster.map((r) => r.studentId));
  const startMs = (cls.recordingSource === 'link' && rec?.startedAt ? rec.startedAt : cls.startsAt).getTime();
  const recordIds = new Set(records.map((r) => r.studentId));
  const missing = roster.filter((r) => !recordIds.has(r.studentId));
  const rows: AttendanceRowView[] = [
    ...records.map((a) => {
      const s = roster.find((r) => r.studentId === a.studentId);
      return {
        studentId: a.studentId,
        taken: true,
        name: s?.name ?? 'Former student',
        batches: batchRows.filter((b) => b.studentId === a.studentId).map((b) => b.batchName),
        status: a.status,
        aiStatus: a.aiStatus,
        source: a.source,
        joinedAt: a.joinedAt?.toISOString() ?? null,
        lateByMin: a.joinedAt ? Math.max(0, Math.round((a.joinedAt.getTime() - startMs) / 60_000)) : null,
        minutes: a.minutes,
        talkSec: a.talkSec,
        spoke: a.spoke,
        leftEarly: a.leftEarly,
        note: a.note,
        overallRate: rates.get(a.studentId) ?? null,
      };
    }),
    ...missing.map((s) => ({
      studentId: s.studentId,
      taken: false,
      name: s.name,
      batches: batchRows.filter((b) => b.studentId === s.studentId).map((b) => b.batchName),
      status: 'absent' as const,
      aiStatus: 'absent' as const,
      source: 'ai' as const,
      joinedAt: null,
      lateByMin: null,
      minutes: 0,
      talkSec: 0,
      spoke: false,
      leftEarly: false,
      note: null,
      overallRate: rates.get(s.studentId) ?? null,
    })),
  ]
    .sort((x, y) => x.name.localeCompare(y.name));

  const unmatchedRows = rec
    ? await db
        .select()
        .from(participants)
        .where(and(eq(participants.recordingId, rec.id), eq(participants.isHost, false)))
        .orderBy(asc(participants.name))
    : [];
  const counts = countOf(rows.filter((r) => r.taken));
  return {
    classId: cls.id,
    classTitle: cls.title,
    meetingPlatform: cls.meetingPlatform,
    durationMin: Math.max(1, Math.round((rec?.durationSec ?? cls.durationMin * 60) / 60)),
    hasRecording: rec?.status === 'done',
    fromUpload: rec?.source === 'upload',
    rows,
    counts: { ...counts, ...attendanceRate(counts) },
    unmatched: unmatchedRows
      .filter((p) => !p.studentId)
      .map((p) => ({ participantId: p.id, name: p.name ?? 'Guest', suggestedStudentId: p.suggestedStudentId, confidence: p.matchConfidence })),
    roster: roster.map((r) => ({ studentId: r.studentId, name: r.name })).sort((a, b) => a.name.localeCompare(b.name)),
    editedCount: rows.filter((r) => r.source === 'teacher').length,
  };
}

type ClassRowOf = Awaited<ReturnType<typeof loadTeacherClass>>;

/**
 * Students whose attendance this teacher may change in this class: everyone for the class's teacher and workspace
 * admins; for a co-teacher, only students in the class's batches that they teach.
 */
async function writableRoster(ctx: TeacherContext, cls: ClassRowOf) {
  const roster = await classRoster(cls.id, cls.orgId);
  if (cls.teacherId === ctx.userId || ctx.isOrgAdmin) return roster;
  const mine = await getDb()
    .select({ studentId: enrollments.studentId })
    .from(classBatches)
    .innerJoin(batchTeachers, and(eq(batchTeachers.batchId, classBatches.batchId), eq(batchTeachers.userId, ctx.userId)))
    .innerJoin(enrollments, and(eq(enrollments.batchId, classBatches.batchId), eq(enrollments.status, 'active')))
    .where(eq(classBatches.classId, cls.id));
  const allowed = new Set(mine.map((m) => m.studentId));
  return roster.filter((r) => allowed.has(r.studentId));
}

async function requireRosterStudent(ctx: TeacherContext, cls: ClassRowOf, studentId: string) {
  const roster = await writableRoster(ctx, cls);
  if (!roster.some((r) => r.studentId === studentId)) throw notFound('Student');
}

/** Teacher sets a student's status (marks the row "Set by you"). Creates the row for classes without a recording. */
export async function setAttendanceStatus(
  ctx: TeacherContext,
  input: { classId: string; studentId: string; status: AttendanceStatus },
) {
  requireFeature(ctx, 'attendance');
  const cls = await loadTeacherClass(ctx, input.classId);
  await requireRosterStudent(ctx, cls, input.studentId);
  await getDb()
    .insert(attendance)
    .values({
      orgId: cls.orgId,
      classId: cls.id,
      studentId: input.studentId,
      status: input.status,
      aiStatus: 'absent',
      source: 'teacher',
      overriddenById: ctx.userId,
    })
    .onConflictDoUpdate({
      target: [attendance.classId, attendance.studentId],
      set: { status: input.status, source: 'teacher', overriddenById: ctx.userId },
    });
  await track(ctx, 'attendance.overridden', { status: input.status });
  return { ok: true };
}

export async function setAttendanceNote(ctx: TeacherContext, input: { classId: string; studentId: string; note: string }) {
  requireFeature(ctx, 'attendance');
  const cls = await loadTeacherClass(ctx, input.classId);
  await requireRosterStudent(ctx, cls, input.studentId);
  const [row] = await getDb()
    .update(attendance)
    .set({ note: input.note.trim() || null })
    .where(inOrg(attendance, cls.orgId, eq(attendance.classId, cls.id), eq(attendance.studentId, input.studentId)))
    .returning({ id: attendance.id });
  if (!row) throw notFound('Attendance');
  return { ok: true };
}

export async function markAllPresent(ctx: TeacherContext, classId: string) {
  requireFeature(ctx, 'attendance');
  const cls = await loadTeacherClass(ctx, classId);
  const roster = await writableRoster(ctx, cls);
  if (roster.length === 0) return { ok: true };
  const db = getDb();
  for (const s of roster) {
    await db
      .insert(attendance)
      .values({ orgId: cls.orgId, classId: cls.id, studentId: s.studentId, status: 'present', aiStatus: 'absent', source: 'teacher', overriddenById: ctx.userId })
      .onConflictDoNothing({ target: [attendance.classId, attendance.studentId] });
  }
  await db
    .update(attendance)
    .set({ status: 'present', source: 'teacher', overriddenById: ctx.userId })
    .where(
      inOrg(
        attendance,
        cls.orgId,
        eq(attendance.classId, cls.id),
        ne(attendance.status, 'present'),
        inArray(
          attendance.studentId,
          roster.map((s) => s.studentId),
        ),
      ),
    );
  return { ok: true };
}

/** "Undo my changes": back to what the AI worked out. Notes are kept. */
export async function undoMyChanges(ctx: TeacherContext, classId: string) {
  requireFeature(ctx, 'attendance');
  const cls = await loadTeacherClass(ctx, classId);
  const allowed = new Set((await writableRoster(ctx, cls)).map((r) => r.studentId));
  const rows = (
    await getDb()
      .select({ id: attendance.id, aiStatus: attendance.aiStatus, studentId: attendance.studentId })
      .from(attendance)
      .where(inOrg(attendance, cls.orgId, eq(attendance.classId, cls.id), eq(attendance.source, 'teacher')))
  ).filter((r) => allowed.has(r.studentId));
  for (const r of rows) {
    await getDb()
      .update(attendance)
      .set({ status: r.aiStatus, source: 'ai', overriddenById: null })
      .where(eq(attendance.id, r.id));
  }
  return { reverted: rows.length };
}

/** Teacher links an unmatched participant to a student (or clears it), then attendance is recomputed. */
export async function confirmParticipant(
  ctx: TeacherContext,
  input: { classId: string; participantId: string; studentId: string | null },
) {
  requireFeature(ctx, 'attendance');
  const cls = await loadTeacherClass(ctx, input.classId);
  if (input.studentId) await requireRosterStudent(ctx, cls, input.studentId);
  else if (cls.teacherId !== ctx.userId && !ctx.isOrgAdmin) throw notFound('Participant');
  const [row] = await getDb()
    .update(participants)
    .set({
      studentId: input.studentId,
      matchMethod: input.studentId ? 'teacher' : null,
      matchConfidence: input.studentId ? 1 : null,
      suggestedStudentId: null,
    })
    .where(inOrg(participants, cls.orgId, eq(participants.id, input.participantId), eq(participants.classId, cls.id)))
    .returning({ id: participants.id });
  if (!row) throw notFound('Participant');
  await computeAttendance(cls.id);
  return { ok: true };
}

export async function recomputeForTeacher(ctx: TeacherContext, classId: string) {
  requireFeature(ctx, 'attendance');
  const cls = await loadTeacherClass(ctx, classId);
  return computeAttendance(cls.id);
}

function csvCell(v: string | number | null): string {
  const s = v === null ? '' : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export async function exportAttendanceCsv(ctx: TeacherContext, classId: string): Promise<{ filename: string; csv: string }> {
  const data = await getTeacherAttendance(ctx, classId);
  const header = ['Student', 'Batch', 'Status', 'Set by', 'Joined at', 'Minutes in class', 'Talk time (min)', 'Left early', 'Note'];
  const lines = data.rows.map((r) =>
    [
      r.name,
      r.batches.join('; '),
      r.status,
      r.source === 'teacher' ? 'Teacher' : 'Automatic',
      r.joinedAt,
      r.minutes,
      Math.round(r.talkSec / 60),
      r.leftEarly ? 'yes' : 'no',
      r.note,
    ]
      .map(csvCell)
      .join(','),
  );
  const safe = data.classTitle.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').slice(0, 60) || 'class';
  await track(ctx, 'attendance.exported', { classId });
  return { filename: `attendance-${safe}.csv`, csv: [header.join(','), ...lines].join('\n') };
}

/** Optional: tells absent students (with an account) they missed the class. */
export async function notifyAbsentStudents(ctx: TeacherContext, classId: string) {
  requireFeature(ctx, 'attendance');
  const cls = await loadTeacherClass(ctx, classId);
  const allowed = new Set((await writableRoster(ctx, cls)).map((r) => r.studentId));
  const absent = (
    await getDb()
      .select({ studentId: attendance.studentId })
      .from(attendance)
      .where(inOrg(attendance, cls.orgId, eq(attendance.classId, cls.id), eq(attendance.status, 'absent')))
  ).filter((a) => allowed.has(a.studentId));
  if (absent.length === 0) throw new AppError('CONFLICT', { message: 'No absent students to notify.' });
  // The one way to reach students: in-app when the portal is on, email otherwise; deduped per class.
  const result = await deliverToStudents({
    feature: 'attendance',
    type: 'attendance.missed',
    orgId: cls.orgId,
    teacherId: cls.teacherId,
    studentIds: absent.map((a) => a.studentId),
    title: `You missed "${cls.title}"`,
    body: 'Catch up with the recording and summary when your teacher shares them.',
    href: `/learn/classes/${cls.id}`,
    dedupeKey: `attendance.missed:${cls.id}`,
  });
  return { notified: result.inApp + result.emailed };
}

// ---------------------------------------------------------------- student

export interface StudentAttendanceRow {
  classId: string;
  title: string;
  startsAt: string;
  status: AttendanceStatus;
  minutes: number;
  joinedAt: string | null;
  orgName: string;
}

/** The student's own attendance across their teachers (only where `attendance` is on for that teacher). */
export async function getMyAttendance(ctx: StudentContext) {
  if (ctx.studentIds.length === 0) return { rows: [], counts: { present: 0, late: 0, absent: 0, excused: 0, total: 0, attended: 0, rate: 0 } };
  const rows = await getDb()
    .select({
      classId: classes.id,
      title: classes.title,
      startsAt: classes.startsAt,
      teacherId: classes.teacherId,
      orgId: classes.orgId,
      status: attendance.status,
      minutes: attendance.minutes,
      joinedAt: attendance.joinedAt,
    })
    .from(attendance)
    .innerJoin(classes, eq(classes.id, attendance.classId))
    .where(inArray(attendance.studentId, ctx.studentIds))
    .orderBy(asc(classes.startsAt));
  const allowed = new Map<string, boolean>();
  const visible: StudentAttendanceRow[] = [];
  for (const r of rows) {
    const key = `${r.teacherId}:${r.orgId}`;
    if (!allowed.has(key)) {
      const taught = ctx.teachers.some((t) => t.teacherId === r.teacherId && t.orgId === r.orgId);
      allowed.set(key, taught && (await studentFeaturesFor({ teacherId: r.teacherId, orgId: r.orgId })).features.has('attendance'));
    }
    if (!allowed.get(key)) continue;
    visible.push({
      classId: r.classId,
      title: r.title,
      startsAt: r.startsAt.toISOString(),
      status: r.status,
      minutes: r.minutes,
      joinedAt: r.joinedAt?.toISOString() ?? null,
      orgName: ctx.rosters.find((x) => x.orgId === r.orgId)?.orgName ?? '',
    });
  }
  const counts = countOf(visible);
  return { rows: visible.reverse(), counts: { ...counts, ...attendanceRate(counts) } };
}

/** One class, the student's own row ("My attendance" tab). */
export async function getMyClassAttendance(ctx: StudentContext, classId: string) {
  const { cls, studentId } = await loadStudentClass(ctx, classId, 'attendance');
  const [row] = await getDb()
    .select()
    .from(attendance)
    .where(and(eq(attendance.classId, cls.id), eq(attendance.studentId, studentId)))
    .limit(1);
  return {
    cls: { id: cls.id, title: cls.title, startsAt: cls.startsAt.toISOString(), durationMin: cls.durationMin, status: cls.status },
    row: row
      ? { status: row.status, minutes: row.minutes, joinedAt: row.joinedAt?.toISOString() ?? null, talkSec: row.talkSec, leftEarly: row.leftEarly }
      : null,
  };
}

/** Attendance rate of a batch over the teacher's classes (dashboards / insights). */
export async function batchAttendanceRate(ctx: TeacherContext, batchId: string) {
  requireFeature(ctx, 'attendance');
  const rows = await getDb()
    .select({ status: attendance.status })
    .from(attendance)
    .innerJoin(classBatches, eq(classBatches.classId, attendance.classId))
    .where(and(eq(attendance.orgId, ctx.orgId), eq(classBatches.batchId, batchId)));
  return attendanceRate(countOf(rows));
}

/**
 * "5/6 attended" per class for the classes list. Only classes in the teacher's workspace; classes nobody has taken
 * attendance for are left out.
 */
export async function attendanceByClass(ctx: TeacherContext, classIds: readonly string[]) {
  requireFeature(ctx, 'attendance');
  const out = new Map<string, { attended: number; total: number }>();
  if (classIds.length === 0) return out;
  const rows = await getDb()
    .select({ classId: attendance.classId, status: attendance.status })
    .from(attendance)
    .where(inOrg(attendance, ctx.orgId, inArray(attendance.classId, [...classIds])));
  const byClass = new Map<string, { status: AttendanceStatus }[]>();
  for (const r of rows) byClass.set(r.classId, [...(byClass.get(r.classId) ?? []), r]);
  for (const [classId, list] of byClass) {
    const { attended, total } = attendanceRate(countOf(list));
    out.set(classId, { attended, total });
  }
  return out;
}
