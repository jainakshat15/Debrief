import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  aiUsage,
  attendance,
  classBatches,
  classes,
  classQuestions,
  contentItems,
  grades,
  recordings,
  usageEvents,
} from '@/db/schema';
import { getContributions } from '@/features/registry';
import { getTeacherContext } from '@/lib/context';
import { getDb } from '@/lib/db';
import { createTestDb, type TestDb } from '@/lib/db/test-db';
import { FEATURE_KEYS, type FeatureKey } from '@/lib/features/keys';
import { actAs, makeStudent, makeTeacher, platformOn } from '@/lib/testing';
import { createBatch, setTeacherFeatures } from '@/lib/tenancy';
import { belowSpans } from './components/home';
import { ClassByClassPanel } from './components/insight-panels';
import { classByClass, teacherUsage } from './server/insights';

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
  await platformOn(FEATURE_KEYS);
});
afterAll(async () => {
  await t.close();
});
beforeEach(() => actAs(null));

const DAY = 86_400_000;
const ALL: FeatureKey[] = [
  'dashboard',
  'scheduling',
  'recording',
  'attendance',
  'summaries',
  'class_qa',
  'assignments',
  'content_library',
  'quizzes',
];

/** A teacher with two batches (A: two students, B: one), three recorded classes and data on each. */
async function world() {
  const teacher = await makeTeacher({ features: ALL, name: 'Priya Sharma' });
  const { batchId: batchA } = await createBatch({ orgId: teacher.orgId, name: 'DSA 7', teacherId: teacher.userId });
  const { batchId: batchB } = await createBatch({ orgId: teacher.orgId, name: 'JEE B3', teacherId: teacher.userId });
  const a1 = await makeStudent({ orgId: teacher.orgId, teacherId: teacher.userId, batchId: batchA, name: 'Aarav' });
  const a2 = await makeStudent({ orgId: teacher.orgId, teacherId: teacher.userId, batchId: batchA, name: 'Sneha' });
  const b1 = await makeStudent({ orgId: teacher.orgId, teacherId: teacher.userId, batchId: batchB, name: 'Kabir' });
  const db = getDb();
  const mk = (title: string, daysAgo: number, status: 'ready' | 'needs_review' | 'scheduled' = 'ready') => ({
    orgId: teacher.orgId,
    teacherId: teacher.userId,
    title,
    startsAt: new Date(Date.now() - daysAgo * DAY),
    status,
  });
  const [c1, c2, c3, later] = await db
    .insert(classes)
    .values([mk('Trees', 9), mk('Graphs', 5), mk('Heaps', 2, 'needs_review'), mk('Next week', -7, 'scheduled')])
    .returning({ id: classes.id });
  await db.insert(classBatches).values([
    { orgId: teacher.orgId, classId: c1!.id, batchId: batchA },
    { orgId: teacher.orgId, classId: c2!.id, batchId: batchA },
    { orgId: teacher.orgId, classId: c2!.id, batchId: batchB },
    { orgId: teacher.orgId, classId: c3!.id, batchId: batchB },
  ]);
  const att = (classId: string, studentId: string, status: 'present' | 'late' | 'absent' | 'excused') => ({
    orgId: teacher.orgId,
    classId,
    studentId,
    status,
  });
  await db.insert(attendance).values([
    att(c1!.id, a1.studentId, 'present'),
    att(c1!.id, a2.studentId, 'absent'),
    att(c2!.id, a1.studentId, 'present'),
    att(c2!.id, a2.studentId, 'late'),
    att(c2!.id, b1.studentId, 'absent'),
    att(c3!.id, b1.studentId, 'excused'),
  ]);
  const grade = (classId: string, studentId: string, source: 'assignment' | 'quiz', score: number) => ({
    orgId: teacher.orgId,
    studentId,
    teacherId: teacher.userId,
    source,
    sourceId: `src_${classId}_${studentId}_${source}`,
    title: 'Work',
    classId,
    score,
    maxScore: 10,
    gradedAt: new Date(),
  });
  await db.insert(grades).values([
    grade(c1!.id, a1.studentId, 'assignment', 8),
    grade(c1!.id, a2.studentId, 'quiz', 4),
    grade(c2!.id, b1.studentId, 'quiz', 9),
  ]);
  await db.insert(classQuestions).values([
    { orgId: teacher.orgId, classId: c2!.id, studentId: a1.studentId, text: 'Why BFS?' },
    { orgId: teacher.orgId, classId: c2!.id, studentId: b1.studentId, text: 'And DFS?' },
  ]);
  return { teacher, batchA, batchB, a1, a2, b1, c1: c1!.id, c2: c2!.id, c3: c3!.id, later: later!.id };
}

describe('dashboard: class by class', () => {
  it('lists the last recorded classes oldest first with attendance, score and questions, per batch', async () => {
    const w = await world();
    actAs(w.teacher.user, { workspace: w.teacher.orgId });
    const trend = await classByClass(await getTeacherContext());
    expect(trend?.series).toEqual({ attendance: true, score: true, questions: true });
    const all = trend!.views.find((v) => v.key === 'all')!;
    expect(all.classes.map((c) => c.title)).toEqual(['Trees', 'Graphs', 'Heaps']);
    expect(all.classes.map((c) => c.attendance)).toEqual([50, 67, null]);
    expect(all.classes.map((c) => c.score)).toEqual([60, 90, null]);
    expect(all.classes.map((c) => c.questions)).toEqual([0, 2, 0]);

    const a = trend!.views.find((v) => v.key === w.batchA)!;
    expect(a.label).toBe('DSA 7');
    expect(a.classes.map((c) => c.title)).toEqual(['Trees', 'Graphs']);
    expect(a.classes[1]).toMatchObject({ attendance: 100, score: null, questions: 1 });
    const b = trend!.views.find((v) => v.key === w.batchB)!;
    expect(b.classes.map((c) => c.title)).toEqual(['Graphs', 'Heaps']);
    expect(b.classes[0]).toMatchObject({ attendance: 0, score: 90, questions: 1 });
  });

  it('leaves out each series when its feature is off, and hides the panel when none is on', async () => {
    const w = await world();
    actAs(w.teacher.user, { workspace: w.teacher.orgId });
    await setTeacherFeatures(w.teacher.userId, ['dashboard', 'scheduling', 'recording', 'summaries', 'class_qa']);
    const trend = await classByClass(await getTeacherContext());
    expect(trend?.series).toEqual({ attendance: false, score: false, questions: true });
    const all = trend!.views[0]!;
    expect(all.classes.every((c) => c.attendance === null && c.score === null)).toBe(true);

    await setTeacherFeatures(w.teacher.userId, ['dashboard', 'scheduling']);
    const ctx = await getTeacherContext();
    expect(await classByClass(ctx)).toBeNull();
    expect(await ClassByClassPanel({ ctx })).toBeNull();

    await setTeacherFeatures(w.teacher.userId, ALL.filter((k) => k !== 'dashboard'));
    await expect(classByClass(await getTeacherContext())).rejects.toMatchObject({ code: 'FEATURE_DISABLED' });
    const ids = getContributions(new Set(ALL.filter((k) => k !== 'dashboard')), 'dashboardWidgets').map((x) => x.id);
    expect(ids).not.toContain('dashboard.class-by-class');
    expect(ids).not.toContain('dashboard.usage');
  });

  it("never shows another teacher's classes", async () => {
    const w = await world();
    const other = await makeTeacher({ features: ALL, name: 'Elena Brooks' });
    actAs(other.user, { workspace: other.orgId });
    const trend = await classByClass(await getTeacherContext());
    expect(trend?.views).toEqual([]);
    expect(w.c1).toBeTruthy();
  });
});

describe('dashboard: usage · last 30 days', () => {
  it('counts recordings, AI spend, active students and content made in this workspace', async () => {
    const w = await world();
    const db = getDb();
    const now = Date.now();
    await db.insert(recordings).values([
      { orgId: w.teacher.orgId, classId: w.c1, source: 'bot', provider: 'recall', status: 'done', durationSec: 3600, startedAt: new Date(now - 9 * DAY) },
      { orgId: w.teacher.orgId, classId: w.c2, source: 'bot', provider: 'recall', status: 'done', durationSec: 1800, startedAt: new Date(now - 5 * DAY) },
      // Too old, and failed: not counted.
      { orgId: w.teacher.orgId, classId: w.c3, source: 'bot', provider: 'recall', status: 'done', durationSec: 999, startedAt: new Date(now - 45 * DAY) },
      { orgId: w.teacher.orgId, classId: w.c3, source: 'bot', provider: 'recall', status: 'failed', durationSec: 999, startedAt: new Date(now - DAY) },
    ]);
    const ai = (orgId: string, teacherId: string, cost: number, at = new Date()) => ({
      orgId,
      teacherId,
      userId: teacherId,
      feature: 'summaries',
      task: 'summaries.class_summary',
      taskKind: 'generate',
      tier: 'standard',
      model: 'm',
      provider: 'fake',
      status: 'ok' as const,
      costMicroUsd: cost,
      createdAt: at,
    });
    const other = await makeTeacher({ features: ALL, name: 'Elena Brooks' });
    await db.insert(aiUsage).values([
      ai(w.teacher.orgId, w.teacher.userId, 1_250_000),
      ai(w.teacher.orgId, w.teacher.userId, 250_000),
      ai(w.teacher.orgId, w.teacher.userId, 9_000_000, new Date(now - 40 * DAY)),
      ai(other.orgId, other.userId, 7_000_000),
    ]);
    const ev = (userId: string, teacherId: string, orgId: string, role: 'student' | 'teacher') => ({
      event: 'platform.signed_in',
      userId,
      teacherId,
      orgId,
      role,
    });
    await db.insert(usageEvents).values([
      ev(w.a1.userId, w.teacher.userId, w.teacher.orgId, 'student'),
      ev(w.a1.userId, w.teacher.userId, w.teacher.orgId, 'student'),
      ev(w.b1.userId, w.teacher.userId, w.teacher.orgId, 'student'),
      ev(w.teacher.userId, w.teacher.userId, w.teacher.orgId, 'teacher'),
      ev(w.a2.userId, other.userId, other.orgId, 'student'),
    ]);
    await db.insert(contentItems).values([
      { orgId: w.teacher.orgId, ownerId: w.teacher.userId, type: 'notes', title: 'Graph notes' },
      { orgId: other.orgId, ownerId: other.userId, type: 'notes', title: 'Not mine' },
    ]);

    actAs(w.teacher.user, { workspace: w.teacher.orgId });
    const u = await teacherUsage(await getTeacherContext());
    expect(u.recording).toMatchObject({ classes: 2, minutes: 90 });
    expect(u.recording!.weeks).toHaveLength(5);
    expect(u.recording!.weeks.reduce((s, x) => s + x.minutes, 0)).toBe(90);
    expect(u.ai).toMatchObject({ spentMicroUsd: 1_500_000, calls: 2 });
    expect(u.activeStudents).toBe(2);
    expect(u.contentMade).toBe(1);

    await setTeacherFeatures(w.teacher.userId, ['dashboard']);
    const off = await teacherUsage(await getTeacherContext());
    expect(off.recording).toBeNull();
    expect(off.contentMade).toBeNull();
  });
});

describe('dashboard: layout of the panels below the columns', () => {
  it('pairs panels, spans lonely ones and the usage card', () => {
    expect(belowSpans(['dashboard.batches', 'dashboard.class-by-class', 'dashboard.weak-topics', 'dashboard.syllabus', 'dashboard.usage'])).toEqual([
      false,
      false,
      false,
      false,
      true,
    ]);
    expect(belowSpans(['dashboard.batches', 'dashboard.weak-topics', 'dashboard.syllabus', 'dashboard.usage'])).toEqual([
      false,
      false,
      true,
      true,
    ]);
    expect(belowSpans(['dashboard.batches'])).toEqual([true]);
  });
});
