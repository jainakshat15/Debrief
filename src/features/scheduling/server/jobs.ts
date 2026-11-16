import 'server-only';
import { and, eq, inArray, isNotNull } from 'drizzle-orm';
import { z } from 'zod';
import { batches, classBatches, classes, classInvites, students } from '@/db/schema';
import { getDb, type Db } from '@/lib/db';
import { formatDateTime, formatTime } from '@/lib/dates';
import { isAppError } from '@/lib/errors';
import { defineJob, enqueue } from '@/lib/jobs';
import { notify } from '@/lib/notifications';
import { markClassStatus } from './status';

const reminderPayload = z.object({
  classId: z.string(),
  orgId: z.string(),
  kind: z.enum(['24h', '15m']),
  /** The start the reminder was planned for; a rescheduled class gets fresh reminders. */
  startsAt: z.string(),
});

/** Reminder to the teacher and invited students (24 h and 15 min before). Needs `notifications` (notify checks). */
export const classReminderJob = defineJob({
  name: 'scheduling.reminder',
  feature: 'scheduling',
  schema: reminderPayload,
  maxAttempts: 3,
  handler: async (p) => {
    const db = getDb();
    const [row] = await db
      .select()
      .from(classes)
      .where(and(eq(classes.id, p.classId), eq(classes.orgId, p.orgId)))
      .limit(1);
    if (!row || row.status !== 'scheduled' || row.startsAt.toISOString() !== p.startsAt) return { skipped: 'stale' };
    const [invited, batchRows] = await Promise.all([
      db
        .select({ studentId: classInvites.studentId, status: classInvites.status })
        .from(classInvites)
        .where(eq(classInvites.classId, row.id)),
      db
        .select({ name: batches.name })
        .from(classBatches)
        .innerJoin(batches, eq(batches.id, classBatches.batchId))
        .where(eq(classBatches.classId, row.id)),
    ]);
    const accepted = invited.filter((r) => r.status === 'accepted').length;
    // "Sun, 15 Nov 2026, 8:00 pm · DSA Batch 7 · 3 of 6 accepted" (the teacher's line; students get the time).
    const teacherBody = [
      formatDateTime(row.startsAt, { timeZone: row.timeZone }),
      batchRows.map((b) => b.name).join(', '),
      invited.length ? `${accepted} of ${invited.length} accepted` : '',
    ]
      .filter(Boolean)
      .join(' · ');
    const when =
      p.kind === '24h'
        ? `tomorrow at ${formatTime(row.startsAt, { timeZone: row.timeZone })}`
        : 'in 15 minutes';
    const common = {
      feature: 'scheduling' as const,
      type: `scheduling.reminder_${p.kind}`,
      orgId: row.orgId,
      teacherId: row.teacherId,
      title: `${row.title} starts ${when}`,
      body: formatDateTime(row.startsAt, { timeZone: row.timeZone }),
      data: { classId: row.id },
    };
    // Students: in-app when their teacher's portal is on, email otherwise (only the day-before reminder).
    // Loaded on use: the student portal's public API pulls in UI (the notifications bell), which must not load in
    // non-Next processes that import scheduling's jobs (the seed script, the worker).
    const { deliverToStudents } = await import('@/features/student_portal');
    const toStudents = await deliverToStudents({
      ...common,
      studentIds: invited.map((r) => r.studentId),
      href: `/learn/classes/${row.id}`,
      dedupeKey: `${row.id}:${p.kind}:${p.startsAt}`,
      emailFallback: p.kind === '24h',
    });
    const toTeacher = await notify({
      ...common,
      audience: 'teacher',
      body: teacherBody,
      userIds: [row.teacherId],
      href: `/teach/classes/${row.id}`,
    });
    return { students: toStudents.inApp + toStudents.emailed, teacher: toTeacher.delivered };
  },
});

/** A class still `scheduled` two hours after it ended was never recorded: mark it `completed`. */
export const autoCompleteJob = defineJob({
  name: 'scheduling.auto_complete',
  feature: 'scheduling',
  schema: z.object({ classId: z.string(), orgId: z.string() }),
  maxAttempts: 3,
  handler: async (p) => {
    const [row] = await getDb()
      .select({ status: classes.status, startsAt: classes.startsAt, durationMin: classes.durationMin })
      .from(classes)
      .where(and(eq(classes.id, p.classId), eq(classes.orgId, p.orgId)))
      .limit(1);
    if (!row || row.status !== 'scheduled') return { skipped: 'not scheduled' };
    const end = row.startsAt.getTime() + row.durationMin * 60_000;
    if (end > Date.now()) return { skipped: 'not over yet' };
    try {
      await markClassStatus({ orgId: p.orgId, classId: p.classId, to: 'completed', from: ['scheduled'] });
    } catch (error) {
      if (isAppError(error) && error.code === 'CONFLICT') return { skipped: 'moved on' };
      throw error;
    }
    return { completed: true };
  },
});

export const AUTO_COMPLETE_AFTER_MIN = 120;

/** Queues reminders and auto-complete for classes (idempotent per class + start time). */
export async function enqueueClassJobs(
  rows: { id: string; orgId: string; teacherId: string; startsAt: Date; durationMin: number }[],
  db?: Db,
) {
  const now = Date.now();
  for (const r of rows) {
    const start = r.startsAt.getTime();
    const key = `${r.id}:${start}`;
    for (const [kind, before] of [
      ['24h', 24 * 60],
      ['15m', 15],
    ] as const) {
      const runAt = start - before * 60_000;
      if (runAt <= now) continue;
      await enqueue(
        classReminderJob,
        { classId: r.id, orgId: r.orgId, kind, startsAt: r.startsAt.toISOString() },
        { runAt: new Date(runAt), dedupeKey: `scheduling.reminder:${kind}:${key}`, orgId: r.orgId, teacherId: r.teacherId, db },
      );
    }
    await enqueue(
      autoCompleteJob,
      { classId: r.id, orgId: r.orgId },
      {
        runAt: new Date(Math.max(now, start + (r.durationMin + AUTO_COMPLETE_AFTER_MIN) * 60_000)),
        dedupeKey: `scheduling.auto_complete:${key}:${r.durationMin}`,
        orgId: r.orgId,
        teacherId: r.teacherId,
        db,
      },
    );
  }
}

/** Account holders among roster students (for in-app notifications). */
export async function userIdsOfStudents(studentIds: readonly string[], db: Db = getDb()) {
  if (studentIds.length === 0) return [];
  const rows = await db
    .select({ userId: students.userId })
    .from(students)
    .where(and(inArray(students.id, [...studentIds]), isNotNull(students.userId)));
  return rows.flatMap((r) => (r.userId ? [r.userId] : []));
}
