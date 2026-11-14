import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { assignmentAudiences, assignments } from '@/db/schema';
import { getStudentContext, getTeacherContext } from '@/lib/context';
import { getDb } from '@/lib/db';
import { createTestDb, type TestDb } from '@/lib/db/test-db';
import type { FeatureKey } from '@/lib/features/keys';
import { newId } from '@/lib/ids';
import { actAs, makeStudent, makeTeacher, platformOn } from '@/lib/testing';
import { createBatch, enrollStudent, setTeacherFeatures, upsertRosterStudent } from '@/lib/tenancy';
import { studentCalendarEvents, teacherCalendarEvents } from './calendar-events';

const FEATURES: FeatureKey[] = ['scheduling', 'assignments', 'student_portal'];
const DAY = 86_400_000;

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
  await platformOn();
});
afterAll(async () => {
  await t.close();
});
beforeEach(() => actAs(null));

async function assignment(input: {
  orgId: string;
  teacherId: string;
  batchId: string;
  title: string;
  dueAt: Date | null;
  status: 'draft' | 'published' | 'closed';
}) {
  const id = newId('asg');
  const db = getDb();
  await db.insert(assignments).values({
    id,
    orgId: input.orgId,
    teacherId: input.teacherId,
    title: input.title,
    dueAt: input.dueAt,
    status: input.status,
  });
  await db.insert(assignmentAudiences).values({
    orgId: input.orgId,
    assignmentId: id,
    audienceKind: 'batch',
    batchId: input.batchId,
  });
  return id;
}

const window = () => ({ from: new Date(Date.now() - 10 * DAY), to: new Date(Date.now() + 10 * DAY) });

async function world() {
  const teacher = await makeTeacher({ features: FEATURES, name: 'Priya' });
  const student = await makeStudent({ orgId: teacher.orgId, teacherId: teacher.userId, name: 'Sneha' });
  const base = { orgId: teacher.orgId, teacherId: teacher.userId, batchId: student.batchId };
  const shared = await assignment({
    ...base,
    title: 'Dijkstra',
    dueAt: new Date(Date.now() + 2 * DAY),
    status: 'published',
  });
  const draft = await assignment({
    ...base,
    title: 'Draft BFS',
    dueAt: new Date(Date.now() + 3 * DAY),
    status: 'draft',
  });
  await assignment({
    ...base,
    title: 'Far away',
    dueAt: new Date(Date.now() + 40 * DAY),
    status: 'published',
  });
  await assignment({ ...base, title: 'No deadline', dueAt: null, status: 'published' });
  return { teacher, student, shared, draft };
}

describe('calendar events contributions (assignment deadlines)', () => {
  it('teacher: own deadlines in the window, drafts drawn as planned', async () => {
    const { teacher, shared, draft } = await world();
    actAs(teacher.user, { workspace: teacher.orgId });
    const events = await teacherCalendarEvents(await getTeacherContext(), window());
    expect(events.map((e) => e.id)).toEqual([`${shared}:due`, `${draft}:due`]);
    expect(events[0]).toMatchObject({ title: 'Dijkstra', status: 'Due', variant: 'solid', durationMin: 0 });
    expect(events[0]?.href).toBe(`/teach/assignments/${shared}`);
    expect(events[1]).toMatchObject({ status: 'Draft due', variant: 'planned' });
  });

  it('student: shared deadlines of their batches only (no drafts), linking to the student page', async () => {
    const { student, shared } = await world();
    actAs(student.user);
    const events = await studentCalendarEvents(await getStudentContext(), window());
    expect(events.map((e) => e.id)).toEqual([`${shared}:due`]);
    expect(events[0]?.href).toBe(`/learn/assignments/${shared}`);
  });

  it('another teacher sees nothing of these deadlines (tenant scoping)', async () => {
    await world();
    const other = await makeTeacher({ features: FEATURES });
    actAs(other.user, { workspace: other.orgId });
    expect(await teacherCalendarEvents(await getTeacherContext(), window())).toEqual([]);
  });

  it('nothing when assignments is off for the teacher (teacher and student calendars)', async () => {
    const { teacher, student } = await world();
    await setTeacherFeatures(teacher.userId, ['scheduling', 'student_portal']);
    actAs(teacher.user, { workspace: teacher.orgId });
    expect(await teacherCalendarEvents(await getTeacherContext(), window())).toEqual([]);
    actAs(student.user);
    expect(await studentCalendarEvents(await getStudentContext(), window())).toEqual([]);
  });

  it('student: per-teacher gating — a teacher with assignments off leaves no deadlines, another teacher’s still show', async () => {
    const { teacher, student } = await world();
    // The same student also learns from a second teacher (assignments on) in another workspace.
    const second = await makeTeacher({ features: FEATURES });
    const { batchId } = await createBatch({
      orgId: second.orgId,
      name: 'Evening batch',
      teacherId: second.userId,
    });
    const { studentId } = await upsertRosterStudent({
      orgId: second.orgId,
      name: student.user.name,
      email: student.user.email,
      userId: student.userId,
    });
    await enrollStudent({ batchId, studentId });
    const theirs = await assignment({
      orgId: second.orgId,
      teacherId: second.userId,
      batchId,
      title: 'Heaps',
      dueAt: new Date(Date.now() + DAY),
      status: 'published',
    });
    await setTeacherFeatures(teacher.userId, ['scheduling', 'student_portal']);

    actAs(student.user);
    const ctx = await getStudentContext();
    expect(ctx.features.has('assignments')).toBe(true);
    expect((await studentCalendarEvents(ctx, window())).map((e) => e.id)).toEqual([`${theirs}:due`]);
  });

  it('the calendar itself requires scheduling', async () => {
    const teacher = await makeTeacher({ features: ['assignments'] });
    actAs(teacher.user, { workspace: teacher.orgId });
    await expect(teacherCalendarEvents(await getTeacherContext(), window())).rejects.toMatchObject({
      code: 'FEATURE_DISABLED',
    });
  });
});
