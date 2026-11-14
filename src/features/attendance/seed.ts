import { and, eq } from 'drizzle-orm';
import { attendance } from '@/db/schema';
import type { FeatureSeed } from '@/lib/seed/types';
import { computeAttendance } from './server/compute';

/**
 * Demo attendance: computed by the real matcher from the seeded meeting participants, then a few teacher edits
 * from the prototype story (Diya excused with a note, a note on Kabir).
 */
export const seed: FeatureSeed = async ({ db, world, log }) => {
  let classes = 0;
  for (const c of world.classes) {
    if (!['graphs-1', 'trees-1', 'doubt-graphs'].includes(c.key)) continue;
    const res = await computeAttendance(c.classId);
    if ('skipped' in res) continue;
    classes++;
    const priya = world.teachers.find((t) => t.key === 'priya');
    const set = async (studentKey: string, patch: Partial<typeof attendance.$inferInsert>) => {
      const sid = world.students.find((s) => s.key === studentKey)?.rosterIds[c.orgId];
      if (!sid) return;
      await db.update(attendance).set(patch).where(and(eq(attendance.classId, c.classId), eq(attendance.studentId, sid)));
    };
    if (c.key === 'graphs-1') {
      await set('diya', { status: 'excused', source: 'teacher', overriddenById: priya?.userId ?? null, note: 'Left early for a college interview. Told me in advance.' });
      await set('kabir', { note: 'Check DFS understanding next class.' });
    }
  }
  log(`attendance for ${classes} recorded classes`);
};
