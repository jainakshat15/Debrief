import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { classes, planItems, platformFeatures } from '@/db/schema';
import { createSubject, saveOutline } from '@/features/syllabus';
import { createClass } from '@/features/scheduling';
import { clearAiFixtures, registerAiFixture } from '@/lib/ai';
import { getTeacherContext } from '@/lib/context';
import { getDb } from '@/lib/db';
import { createTestDb, type TestDb } from '@/lib/db/test-db';
import { addDays, toDateKey } from '@/lib/dates';
import { actAs, makeStudent, makeTeacher, platformOn } from '@/lib/testing';
import { setTeacherFeatures } from '@/lib/tenancy';
import { getSyllabusTree } from '@/features/syllabus';
import { distributeTopics } from '../lib/distribute';
import { addHolidayAction, fillFromChapterAction, savePlanAction, schedulePlanAction } from '../actions';
import { PLANNER_SUGGEST_TASK } from './service';

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
});
afterAll(async () => {
  await t.close();
});
beforeEach(async () => {
  actAs(null);
  await getDb().delete(platformFeatures);
  await platformOn();
});
afterEach(() => clearAiFixtures());

const FEATURES = ['scheduling', 'syllabus', 'planner', 'content_library', 'ai_content'] as const;
const day = (n: number) => toDateKey(addDays(new Date(), n), 'Asia/Kolkata');

describe('distributeTopics', () => {
  it('puts one topic per class day and skips holidays and taken days', () => {
    // 2026-11-16 is a Monday.
    const rows = distributeTopics({
      startDate: '2026-11-16',
      weekdays: [1, 3],
      time: '18:00',
      durationMin: 60,
      batchIds: ['b'],
      topics: ['A', 'B', 'C', 'D'].map((name) => ({ id: name, name, chapterId: 'c', subjectId: 's' })),
      holidays: new Set(['2026-11-18']),
      taken: new Set(['2026-11-23']),
    });
    expect(rows.map((r) => r.date)).toEqual(['2026-11-16', '2026-11-25', '2026-11-30', '2026-12-02']);
  });
});

async function setup() {
  const teacher = await makeTeacher({ features: FEATURES });
  const student = await makeStudent({ orgId: teacher.orgId, teacherId: teacher.userId });
  actAs(teacher.user);
  const ctx = await getTeacherContext();
  const s = await createSubject(ctx, { name: 'DSA', batchIds: [student.batchId] });
  await saveOutline(ctx, {
    subjectId: s.subjectId,
    chapters: [{ name: 'Graphs', topics: [{ name: 'BFS' }, { name: 'DFS' }, { name: 'Dijkstra' }] }],
  });
  const tree = await getSyllabusTree(await getTeacherContext());
  const chapterId = tree.subjects[0]?.chapters[0]?.id ?? '';
  return { teacher, student, subjectId: s.subjectId, chapterId };
}

describe('plan → schedule', () => {
  it('fills from a chapter, flags clashes and holidays, and schedules ready rows in one go', async () => {
    const w = await setup();
    const start = day(7);
    // An existing class on the first day at the same time for this batch → clash.
    const existing = await createClass(await getTeacherContext(), { title: 'Existing', batchIds: [w.student.batchId], date: start, time: '18:00', durationMin: 60 });
    expect(existing.classIds).toHaveLength(1);
    await addHolidayAction({ date: day(8), label: 'Diwali' });
    const filled = await fillFromChapterAction({
      subjectId: w.subjectId,
      chapterId: w.chapterId,
      batchIds: [w.student.batchId],
      startDate: start,
      weekdays: [0, 1, 2, 3, 4, 5, 6],
      time: '18:00',
      durationMin: 60,
    });
    if (!filled.ok) throw new Error(filled.error.message);
    expect(filled.data.rows.map((r) => r.date)).toEqual([start, day(9), day(10)]);
    const first = filled.data.checks.find((c) => c.key === filled.data.rows[0]?.key);
    expect(first?.ready).toBe(false);
    expect(first?.problems[0]?.kind).toBe('batch');

    const saved = await savePlanAction({ name: 'Graphs plan', rows: filled.data.rows });
    if (!saved.ok) throw new Error(saved.error.message);
    expect(saved.data.rows).toHaveLength(3);
    const scheduled = await schedulePlanAction({ planId: saved.data.id });
    if (!scheduled.ok) throw new Error(scheduled.error.message);
    expect(scheduled.data.scheduled).toBe(2);
    expect(scheduled.data.skipped).toHaveLength(1);
    const items = await getDb().select().from(planItems).where(eq(planItems.planId, saved.data.id));
    expect(items.filter((i) => i.classId)).toHaveLength(2);
    const created = await getDb().select().from(classes).where(eq(classes.planItemId, items.find((i) => i.classId)?.id ?? ''));
    expect(created[0]?.plannedTopicIds).toHaveLength(1);
    // Scheduling again only re-tries the skipped row (still clashing).
    const again = await schedulePlanAction({ planId: saved.data.id });
    expect(again.ok && again.data.scheduled).toBe(0);
  });

  it('uses AI to suggest the order and extra sessions', async () => {
    const w = await setup();
    registerAiFixture(PLANNER_SUGGEST_TASK, {
      object: { sessions: [{ title: 'DFS first', topicIndex: 1 }, { title: 'BFS', topicIndex: 0 }, { title: 'Revision', topicIndex: -1 }] },
    });
    const r = await fillFromChapterAction({
      subjectId: w.subjectId,
      chapterId: w.chapterId,
      batchIds: [w.student.batchId],
      startDate: day(20),
      weekdays: [1],
      time: '10:00',
      durationMin: 45,
      useAi: true,
    });
    if (!r.ok) throw new Error(r.error.message);
    expect(r.data.rows.map((x) => x.title)).toEqual(['DFS first', 'BFS', 'Revision']);
    expect(r.data.rows[2]?.topicId).toBeNull();
  });

  it('is blocked when planner is off and plans are private to their teacher', async () => {
    const w = await setup();
    const saved = await savePlanAction({ name: 'Mine', rows: [] });
    if (!saved.ok) throw new Error(saved.error.message);
    const other = await makeTeacher({ features: FEATURES });
    actAs(other.user);
    const steal = await schedulePlanAction({ planId: saved.data.id });
    expect(!steal.ok && steal.error.code).toBe('NOT_FOUND');
    await setTeacherFeatures(w.teacher.userId, ['scheduling', 'syllabus']);
    actAs(w.teacher.user);
    const off = await savePlanAction({ name: 'X', rows: [] });
    expect(!off.ok && off.error.code).toBe('FEATURE_DISABLED');
  });
});
