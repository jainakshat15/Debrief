import 'server-only';
import { and, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { assignments, submissions } from '@/db/schema';
import { getDb, type Db } from '@/lib/db';
import { formatDateTime } from '@/lib/dates';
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

/**
 * Sends the "work due" reminder to students who haven't handed in. Returns how many students were reminded
 * (students without an account can't get in-app reminders and aren't counted).
 */
export async function sendReminders(
  orgId: string,
  assignmentId: string,
  { now = new Date(), timeZone }: { now?: Date; timeZone?: string } = {},
): Promise<{ reminded: number; owing: number }> {
  const db = getDb();
  const { assignment: a, owing } = await studentsStillOwing(orgId, assignmentId, now, db);
  if (!a || a.status !== 'published') return { reminded: 0, owing: 0 };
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
  if (owing.length) {
    await db
      .update(submissions)
      .set({ remindedAt: now })
      .where(
        and(
          eq(submissions.assignmentId, a.id),
          inArray(
            submissions.studentId,
            owing.map((s) => s.id),
          ),
        ),
      );
  }
  return { reminded, owing: owing.length };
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
