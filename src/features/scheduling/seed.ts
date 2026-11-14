import { and, eq, inArray } from 'drizzle-orm';
import { classBatches, classes, classInvites, enrollments } from '@/db/schema';
import { toDateKey } from '@/lib/dates';
import type { FeatureSeed } from '@/lib/seed/types';
import { addDaysToKey, expandWeekly } from './lib/recurrence';
import { enqueueClassJobs } from './server/jobs';

const TZ = 'Asia/Kolkata';

/**
 * Scheduling demo data: invites (with replies) for the core world's classes, and a weekly doubt-hour series for
 * Priya's "Needs support" group so the calendar shows recurrence. Reminders are queued for upcoming classes.
 */
export const seed: FeatureSeed = async ({ db, world, log }) => {
  // Invites for every seeded class: everyone enrolled in its batches.
  let invites = 0;
  for (const c of world.classes) {
    const batchIds = world.batches.filter((b) => c.batchKeys.includes(b.key)).map((b) => b.batchId);
    if (batchIds.length === 0) continue;
    const rows = await db
      .select({ studentId: enrollments.studentId })
      .from(enrollments)
      .where(and(inArray(enrollments.batchId, batchIds), eq(enrollments.status, 'active')));
    const ids = [...new Set(rows.map((r) => r.studentId))];
    if (ids.length === 0) continue;
    const upcoming = c.status === 'scheduled';
    await db
      .insert(classInvites)
      .values(
        ids.map((studentId, i) => ({
          classId: c.classId,
          studentId,
          orgId: c.orgId,
          // Upcoming: most accepted, a few still to reply. Past: all accepted.
          status: upcoming && i % 3 === 2 ? ('pending' as const) : ('accepted' as const),
          sentAt: new Date(c.startsAt.getTime() - 3 * 86_400_000),
          respondedAt: upcoming && i % 3 === 2 ? null : new Date(c.startsAt.getTime() - 2 * 86_400_000),
        })),
      )
      .onConflictDoNothing();
    await db.update(classes).set({ invitesSentAt: new Date(c.startsAt.getTime() - 3 * 86_400_000) }).where(eq(classes.id, c.classId));
    invites += ids.length;
  }

  // A weekly series: Saturday doubt hour for "Needs support" (DSA), next four weeks.
  const priya = world.teachers.find((t) => t.key === 'priya');
  const support = world.batches.find((b) => b.key === 'support');
  const dsa = world.subjects.find((s) => s.key === 'dsa');
  const graphs = dsa?.chapters.find((c) => c.key === 'graphs');
  let series = 0;
  if (priya && support) {
    const today = toDateKey(world.now, TZ);
    const until = addDaysToKey(today, 28);
    const occ = expandWeekly({ startDate: addDaysToKey(today, 1), time: '11:00', weekdays: [6], until, timeZone: TZ });
    const inserted = await db
      .insert(classes)
      .values(
        occ.map((o) => ({
          orgId: support.orgId,
          teacherId: priya.userId,
          title: 'Weekly doubt hour: graphs',
          description: 'Bring the problems you got stuck on this week.',
          startsAt: o.startsAt,
          durationMin: 45,
          timeZone: TZ,
          meetingUrl: 'https://meet.google.com/dbt-hour-wkl',
          meetingPlatform: 'google_meet' as const,
          recordingSource: 'bot' as const,
          subjectId: dsa?.subjectId ?? null,
          chapterId: graphs?.chapterId ?? null,
          recurrence: { freq: 'weekly' as const, weekdays: [6], until },
          invitesSentAt: world.now,
        })),
      )
      .returning();
    const seriesId = inserted[0]?.id ?? null;
    if (seriesId) {
      await db.update(classes).set({ seriesId }).where(inArray(classes.id, inserted.map((r) => r.id)));
      await db.insert(classBatches).values(inserted.map((r) => ({ classId: r.id, batchId: support.batchId, orgId: support.orgId })));
      const members = await db
        .select({ studentId: enrollments.studentId })
        .from(enrollments)
        .where(and(eq(enrollments.batchId, support.batchId), eq(enrollments.status, 'active')));
      if (members.length)
        await db
          .insert(classInvites)
          .values(inserted.flatMap((r) => members.map((m) => ({ classId: r.id, studentId: m.studentId, orgId: support.orgId, sentAt: world.now }))));
      series = inserted.length;
    }
  }

  // Reminders and auto-complete for every upcoming class.
  const upcoming = await db.select().from(classes).where(eq(classes.status, 'scheduled'));
  await enqueueClassJobs(upcoming.filter((c) => c.startsAt.getTime() > world.now.getTime()), db);
  log(`${invites} class invites, a weekly series of ${series} classes, reminders queued`);
};
