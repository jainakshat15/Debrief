import { and, asc, eq, inArray, isNotNull } from 'drizzle-orm';
import { classActionItems, classSummaries, studentProgress } from '@/db/schema';
import type { FeatureSeed } from '@/lib/seed/types';

/**
 * Demo progress for the student side (runs after the summaries seed):
 * - the first class to-do of each shared summary gets a due date (one overdue, the rest in the next days) so they
 *   show in "Due next" — the summaries seed writes AI to-dos without dates;
 * - students with an account read some summaries and ticked off other classes' to-dos, so class cards ("n/m done"), the class
 *   header meter and the teacher's student profile ("Action items") show real progress.
 */
export const seed: FeatureSeed = async ({ db, world, log }) => {
  const day = 86_400_000;
  const now = world.now.getTime();
  const shared = await db
    .select({ classId: classSummaries.classId, orgId: classSummaries.orgId })
    .from(classSummaries)
    .where(isNotNull(classSummaries.publishedAt));
  if (shared.length === 0) return;
  const classIds = shared.map((s) => s.classId);
  const todos = await db
    .select({ id: classActionItems.id, classId: classActionItems.classId, orgId: classActionItems.orgId })
    .from(classActionItems)
    .where(and(inArray(classActionItems.classId, classIds), eq(classActionItems.audience, 'student')))
    .orderBy(asc(classActionItems.classId), asc(classActionItems.position));
  const byClass = new Map<string, typeof todos>();
  for (const t of todos) byClass.set(t.classId, [...(byClass.get(t.classId) ?? []), t]);

  // Due dates on the first to-do of each class.
  let dated = 0;
  for (const [i, list] of [...byClass.values()].entries()) {
    const first = list[0];
    if (!first) continue;
    const dueAt = new Date(i === 0 ? now - day : now + (i + 1) * day);
    await db.update(classActionItems).set({ dueAt }).where(eq(classActionItems.id, first.id));
    dated++;
  }

  // Ticks and reads by students with accounts in the class's workspace.
  const rows: (typeof studentProgress.$inferInsert)[] = [];
  const classesById = new Map(world.classes.map((c) => [c.classId, c]));
  const batchesByKey = new Map(world.batches.map((b) => [b.key, b]));
  for (const [ci, s] of shared.entries()) {
    const cls = classesById.get(s.classId);
    if (!cls) continue;
    const studentKeys = new Set(cls.batchKeys.flatMap((k) => batchesByKey.get(k)?.studentKeys ?? []));
    const list = byClass.get(s.classId) ?? [];
    for (const [si, key] of [...studentKeys].entries()) {
      const st = world.students.find((x) => x.key === key);
      const studentId = st?.rosterIds[s.orgId];
      if (!st?.userId || !studentId) continue;
      // Every other student read the summary; the others ticked the class's to-dos off (so both states show).
      if ((si + ci) % 2 === 0)
        rows.push({ orgId: s.orgId, studentId, classId: s.classId, kind: 'summary_read', refId: s.classId, doneAt: new Date(now - day) });
      else
        for (const tick of list)
          rows.push({ orgId: s.orgId, studentId, classId: s.classId, kind: 'todo_done', refId: tick.id, doneAt: new Date(now - day / 2) });
    }
  }
  if (rows.length) await db.insert(studentProgress).values(rows).onConflictDoNothing();
  log(`${dated} dated class to-dos, ${rows.length} to-dos ticked / summaries read`);
};
