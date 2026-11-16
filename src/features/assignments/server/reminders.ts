import 'server-only';
import { and, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { assignments, submissions } from '@/db/schema';
import { getDb, type Db } from '@/lib/db';
import { DEFAULT_TIME_ZONE, formatDateTime, toDateKey } from '@/lib/dates';
import { defineJob, enqueue } from '@/lib/jobs';
import { notify } from '@/lib/notifications';
import { zId } from '@/lib/validation';
import { workState } from '../policy';
import { assignedStudents } from './roster';

/** Students who still owe work: no submission yet (assigned or missing) or work returned for a redo. */
export async function studentsStillOwing(orgId: string, assignmentId: string, now: Date, db: Db = getDb()) {
  const [a] = await db
    .select()
    .from(assignments)
    .where(and(eq(assignments.orgId, orgId), eq(assignments.id, assignmentId)))
    .limit(1);
  if (!a) return { assignment: null, owing: [] };
  const roster = await assignedStudents(orgId, assignmentId, db);
  const subs = roster.length
    ? await db
        .select()
        .from(submissions)
        .where(
          and(
            eq(submissions.assignmentId, assignmentId),
            inArray(
              submissions.studentId,
              roster.map((r) => r.id),
            ),
          ),
        )
    : [];
  const byStudent = new Map(subs.map((s) => [s.studentId, s]));
  const owing = roster.filter((r) => {
    const st = workState(a, byStudent.get(r.id), now);
    return st === 'assigned' || st === 'missing' || st === 'returned';
  });
  return { assignment: a, owing };
}

/** True when the student was already reminded about this assignment today (the day in `timeZone`). */
export function remindedToday(remindedAt: Date | null | undefined, now: Date, timeZone: string): boolean {
  return Boolean(remindedAt && toDateKey(remindedAt, timeZone) === toDateKey(now, timeZone));
}

export interface ReminderResult {
  /** Students who got the reminder (in-app/email; students without an account can't and aren't counted). */
  reminded: number;
  /** Students (of those asked about) who still owe the work. */
  owing: number;
  /** Students skipped because they were already reminded today. */
  alreadyReminded: number;
}

/**
 * Sends the "work due" reminder to students who haven't handed in — all of them, or only `studentIds` (the per-row
 * "Remind" and the class grid's per-column "Remind N"). At most one reminder per student per assignment per day (the
 * teacher's day): students already reminded today are skipped and counted in `alreadyReminded`.
 */
export async function sendReminders(
  orgId: string,
  assignmentId: string,
  {
    now = new Date(),
    timeZone = DEFAULT_TIME_ZONE,
    studentIds,
  }: { now?: Date; timeZone?: string; studentIds?: readonly string[] } = {},
): Promise<ReminderResult> {
  const db = getDb();
  const { assignment: a, owing: allOwing } = await studentsStillOwing(orgId, assignmentId, now, db);
  if (!a || a.status !== 'published') return { reminded: 0, owing: 0, alreadyReminded: 0 };
  const only = studentIds ? new Set(studentIds) : null;
  const asked = only ? allOwing.filter((s) => only.has(s.id)) : allOwing;
  const prior = asked.length
    ? await db
        .select({ studentId: submissions.studentId, remindedAt: submissions.remindedAt })
        .from(submissions)
        .where(
          and(
            eq(submissions.assignmentId, a.id),
            inArray(
              submissions.studentId,
              asked.map((s) => s.id),
            ),
          ),
        )
    : [];
  const doneToday = new Set(prior.filter((p) => remindedToday(p.remindedAt, now, timeZone)).map((p) => p.studentId));
  const owing = asked.filter((s) => !doneToday.has(s.id));
  if (owing.length === 0) return { reminded: 0, owing: asked.length, alreadyReminded: doneToday.size };
  const userIds = owing.flatMap((s) => (s.userId ? [s.userId] : []));
  const due = a.dueAt ? ` It’s due ${formatDateTime(a.dueAt, { timeZone })}.` : '';
  const result = await notify({
    feature: 'assignments',
    type: 'assignments.reminder',
    orgId,
    teacherId: a.teacherId,
    audience: 'student',
    userIds,
    title: `Reminder: “${a.title}”`,
    body: `You haven’t handed this in yet.${due}`,
    href: `/learn/assignments/${a.id}`,
    email: { actionLabel: 'Open assignment' },
  });
  const reminded = result.suppressed ? 0 : result.delivered;
  await db.update(assignments).set({ lastRemindedAt: now }).where(eq(assignments.id, a.id));
  // Remember the reminder per student (a row with status `opened` and no `openedAt` means "not started"), so the
  // same student isn't reminded twice in a day.
  await db
    .insert(submissions)
    .values(owing.map((s) => ({ orgId, assignmentId: a.id, studentId: s.id, status: 'opened' as const, remindedAt: now })))
    .onConflictDoUpdate({
      target: [submissions.assignmentId, submissions.studentId],
      set: { remindedAt: now },
    });
  return { reminded, owing: asked.length, alreadyReminded: doneToday.size };
}

/** The scheduled reminder. Skips when the assignment changed since it was scheduled (new due date, closed, deleted). */
export const remindJob = defineJob({
  name: 'assignments.remind',
  feature: 'assignments',
  schema: z.object({ orgId: zId('org'), assignmentId: zId('asg'), remindAt: z.string() }),
  maxAttempts: 3,
  handler: async ({ orgId, assignmentId, remindAt }, ctx) => {
    const [a] = await getDb()
      .select({ status: assignments.status, remindAt: assignments.remindAt })
      .from(assignments)
      .where(and(eq(assignments.orgId, orgId), eq(assignments.id, assignmentId)))
      .limit(1);
    if (!a || a.status !== 'published' || a.remindAt?.toISOString() !== remindAt) {
      ctx.log.info({ assignmentId }, 'assignments.remind: stale, skipped');
      return { skipped: true };
    }
    return sendReminders(orgId, assignmentId);
  },
});

/** Schedules the automatic reminder (idempotent per assignment and reminder time). */
export async function scheduleReminder(
  a: { id: string; orgId: string; teacherId: string; remindAt: Date | null; status: string },
  db?: Db,
) {
  if (!a.remindAt || a.status !== 'published' || a.remindAt.getTime() <= Date.now()) return null;
  const remindAt = a.remindAt.toISOString();
  return enqueue(
    remindJob,
    { orgId: a.orgId, assignmentId: a.id, remindAt },
    {
      runAt: a.remindAt,
      dedupeKey: `assignments.remind:${a.id}:${remindAt}`,
      orgId: a.orgId,
      teacherId: a.teacherId,
      db,
    },
  );
}
