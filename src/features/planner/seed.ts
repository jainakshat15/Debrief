import { planItems, plans, teacherHolidays } from '@/db/schema';
import { addDaysToKey, weekdayOf } from '@/features/scheduling';
import { toDateKey } from '@/lib/dates';
import type { FeatureSeed } from '@/lib/seed/types';

const TZ = 'Asia/Kolkata';

/** Planner demo: Priya's draft plan for DSA Batch 7's Dynamic Programming chapter (Mon + Wed) and a day off. */
export const seed: FeatureSeed = async ({ db, world, log }) => {
  const priya = world.teachers.find((t) => t.key === 'priya');
  const dsa7 = world.batches.find((b) => b.key === 'dsa7');
  const dsa = world.subjects.find((s) => s.key === 'dsa');
  const dp = dsa?.chapters.find((c) => c.key === 'dp');
  if (!priya || !dsa7 || !dsa || !dp) return;
  const today = toDateKey(world.now, TZ);
  // Next Monday at least a week away.
  let start = addDaysToKey(today, 7);
  while (weekdayOf(start) !== 1) start = addDaysToKey(start, 1);
  const days: string[] = [];
  for (let d = start; days.length < dp.topics.length; d = addDaysToKey(d, 1)) if ([1, 3].includes(weekdayOf(d))) days.push(d);

  const [plan] = await db
    .insert(plans)
    .values({
      orgId: dsa7.orgId,
      teacherId: priya.userId,
      name: 'DSA Batch 7 · Dynamic Programming',
      meetingPlatform: 'google_meet',
      meetingUrl: 'https://meet.google.com/dsa-dpro-gram',
      timeZone: TZ,
      settings: {
        batchIds: [dsa7.batchId],
        subjectId: dsa.subjectId,
        chapterId: dp.chapterId,
        startDate: start,
        weekdays: [1, 3],
        time: '18:00',
        durationMin: 60,
        topicsPerSession: 1,
      },
    })
    .returning({ id: plans.id });
  if (!plan) return;
  await db.insert(planItems).values(
    dp.topics.map((t, i) => ({
      planId: plan.id,
      orgId: dsa7.orgId,
      position: i,
      title: `DP · ${t.name}`,
      subjectId: dsa.subjectId,
      chapterId: dp.chapterId,
      topicId: t.topicId,
      date: days[i] ?? null,
      time: '18:00',
      durationMin: 60,
      batchIds: [dsa7.batchId],
      note: i === 0 ? 'Start with the Fibonacci call tree from week 3.' : null,
    })),
  );
  await db
    .insert(teacherHolidays)
    .values({ orgId: dsa7.orgId, teacherId: priya.userId, date: addDaysToKey(start, 18), label: 'Mid-term exams' })
    .onConflictDoNothing();
  log(`draft plan with ${dp.topics.length} classes and one day off for Priya`);
};
