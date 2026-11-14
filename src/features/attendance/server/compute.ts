import 'server-only';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { attendance, classes, enrollments, participants, students } from '@/db/schema';
import { classBatchIds, currentRecording } from '@/features/recording';
import { getDb, withTransaction } from '@/lib/db';
import { isFeatureEnabledFor } from '@/lib/features/engine';
import { track } from '@/lib/usage';
import { deriveStatus, matchParticipants } from './matching';

/** Enrolled (active) roster students of a class's batches. */
export async function classRoster(classId: string, orgId: string) {
  const batchIds = await classBatchIds(classId);
  if (batchIds.length === 0) return [];
  const rows = await getDb()
    .selectDistinct({ studentId: students.id, name: students.name, email: students.email, userId: students.userId })
    .from(enrollments)
    .innerJoin(students, eq(students.id, enrollments.studentId))
    .where(
      and(
        eq(enrollments.orgId, orgId),
        inArray(enrollments.batchId, batchIds),
        eq(enrollments.status, 'active'),
        isNull(students.archivedAt),
      ),
    );
  return rows;
}

/**
 * Works out attendance for a class from its recording's participants (`attendance.compute` job, and after the
 * teacher confirms a match). Idempotent. Teacher overrides (`source = 'teacher'`) keep their status; the AI status
 * is always refreshed in `aiStatus` so "Undo my changes" can restore it.
 */
export async function computeAttendance(classId: string): Promise<{ students: number; matched: number } | { skipped: string }> {
  const db = getDb();
  const [cls] = await db.select().from(classes).where(eq(classes.id, classId)).limit(1);
  if (!cls) return { skipped: 'class_missing' };
  if (!(await isFeatureEnabledFor({ teacherId: cls.teacherId, orgId: cls.orgId }, 'attendance'))) {
    return { skipped: 'feature_off' };
  }
  const rec = await currentRecording(cls.orgId, cls.id);
  if (!rec || rec.status !== 'done') return { skipped: 'no_recording' };
  if (rec.source === 'upload') {
    // Uploads have speakers, not a participant list with join/leave times: attendance stays manual.
    return { skipped: 'upload' };
  }
  const roster = await classRoster(cls.id, cls.orgId);
  const people = await db.select().from(participants).where(eq(participants.recordingId, rec.id));
  const matches = matchParticipants(
    people.map((p) => ({
      id: p.id,
      name: p.name,
      email: p.email,
      isHost: p.isHost,
      confirmedStudentId: p.matchMethod === 'teacher' ? p.studentId : undefined,
    })),
    roster,
  );

  const base = rec.startedAt ?? cls.startsAt;
  // A scheduled class starts at its start time; a bot sent late (ad hoc) starts when recording started.
  const classStart = cls.recordingSource === 'link' ? base : cls.startsAt;
  const end = rec.endedAt ?? new Date(base.getTime() + (rec.durationSec ?? cls.durationMin * 60) * 1000);
  const durationSec = Math.max(60, (end.getTime() - classStart.getTime()) / 1000);
  const studentUsers = new Map(roster.map((r) => [r.studentId, r.userId]));

  const perStudent = new Map<string, { joined: Date | null; left: Date | null; presence: number; talk: number; participantId: string }>();
  for (const m of matches) {
    if (!m.studentId) continue;
    const p = people.find((x) => x.id === m.participantId);
    if (!p) continue;
    const cur = perStudent.get(m.studentId);
    const joined = p.firstJoinedAt;
    const left = p.lastLeftAt;
    perStudent.set(m.studentId, {
      joined: cur?.joined && joined ? (cur.joined < joined ? cur.joined : joined) : (cur?.joined ?? joined),
      left: cur?.left && left ? (cur.left > left ? cur.left : left) : (cur?.left ?? left),
      presence: Math.min(durationSec, (cur?.presence ?? 0) + p.presenceSec),
      talk: (cur?.talk ?? 0) + p.talkSec,
      participantId: cur?.participantId ?? p.id,
    });
  }

  const before = new Map(
    (await db.select({ studentId: attendance.studentId, aiStatus: attendance.aiStatus }).from(attendance).where(eq(attendance.classId, cls.id))).map(
      (r) => [r.studentId, r.aiStatus],
    ),
  );
  const newlyPresent: { studentId: string; minutes: number }[] = [];
  await withTransaction(async (tx) => {
    for (const m of matches) {
      await tx
        .update(participants)
        .set({
          studentId: m.studentId,
          userId: m.studentId ? (studentUsers.get(m.studentId) ?? null) : null,
          matchMethod: m.method,
          matchConfidence: m.confidence,
          suggestedStudentId: m.suggestedStudentId,
          role: m.studentId ? 'student' : people.find((p) => p.id === m.participantId)?.isHost ? 'host' : 'guest',
        })
        .where(eq(participants.id, m.participantId));
    }
    for (const s of roster) {
      const seen = perStudent.get(s.studentId);
      const joinedAfterSec = seen ? Math.max(0, ((seen.joined ?? base).getTime() - classStart.getTime()) / 1000) : null;
      const leftBeforeEndSec = seen?.left ? Math.max(0, (end.getTime() - seen.left.getTime()) / 1000) : 0;
      const { status, leftEarly } = deriveStatus({ joinedAfterSec, leftBeforeEndSec });
      const values = {
        joinedAt: seen?.joined ?? null,
        minutes: seen ? Math.max(1, Math.round(seen.presence / 60)) : 0,
        talkSec: seen?.talk ?? 0,
        spoke: (seen?.talk ?? 0) >= 3,
        leftEarly,
        aiStatus: status,
        participantId: seen?.participantId ?? null,
      };
      const prior = before.get(s.studentId);
      if ((status === 'present' || status === 'late') && (prior === undefined || prior === 'absent')) {
        newlyPresent.push({ studentId: s.studentId, minutes: values.minutes });
      }
      await tx
        .insert(attendance)
        .values({ orgId: cls.orgId, classId: cls.id, studentId: s.studentId, status, source: 'ai', ...values })
        .onConflictDoUpdate({
          target: [attendance.classId, attendance.studentId],
          set: {
            ...values,
            status: sql`case when ${attendance.source} = 'ai' then excluded.status else ${attendance.status} end`,
          },
        });
    }
  });
  // Usage for the admin dashboard: minutes each student spent in class (once per student and class).
  for (const p of newlyPresent) {
    await track(
      { kind: 'explicit', userId: studentUsers.get(p.studentId) ?? null, role: 'student', orgId: cls.orgId, teacherId: cls.teacherId },
      'attendance.present',
      { classId: cls.id },
      { quantity: p.minutes },
    );
  }
  return { students: roster.length, matched: perStudent.size };
}
