import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { assignmentAudiences, assignments, grades, jobs as jobsTable, studentFlags, submissions } from '@/db/schema';
import { getDb } from '@/lib/db';
import { createTestDb, type TestDb } from '@/lib/db/test-db';
import { getStudentContext, getTeacherContext } from '@/lib/context';
import type { FeatureKey } from '@/lib/features/keys';
import { createJobRegistry, drainJobs } from '@/lib/jobs';
import { actAs, makeStudent, makeTeacher, platformOn } from '@/lib/testing';
import { setTeacherFeatures } from '@/lib/tenancy';
import { listStudentWork, studentAssignment, studentMarks } from '@/features/assignments';
import { addNoteAction, deleteNoteAction, dismissFlagAction, saveThresholdsAction, updateNoteAction } from './actions';
import { jobs } from './jobs';
import { computeFlags } from './server/flags';
import { enqueueRecompute } from './server/jobs';
import { listNotes, studentProfile, studentsOverview } from './server/service';

const FEATURES: FeatureKey[] = ['student_insights', 'assignments', 'student_portal', 'notifications'];
const DAY = 86_400_000;
const SECRET = 'Parent call: exams until the 20th — confidential';

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
  await platformOn(FEATURES);
});
afterAll(async () => {
  await t.close();
});
beforeEach(() => actAs(null));

async function world() {
  const teacher = await makeTeacher({ features: FEATURES, name: 'Priya Sharma' });
  const good = await makeStudent({ orgId: teacher.orgId, teacherId: teacher.userId, name: 'Sneha Iyer' });
  const behind = await makeStudent({ orgId: teacher.orgId, teacherId: teacher.userId, batchId: good.batchId, name: 'Rohan Gupta' });
  // Two past-due assignments: Sneha handed both in, Rohan none; Rohan also has a low mark.
  for (const title of ['BFS on a grid', 'Trees recap']) {
    const [a] = await getDb()
      .insert(assignments)
      .values({
        orgId: teacher.orgId,
        teacherId: teacher.userId,
        title,
        marks: 10,
        status: 'published',
        dueAt: new Date(Date.now() - 2 * DAY),
        publishedAt: new Date(Date.now() - 5 * DAY),
      })
      .returning({ id: assignments.id });
    await getDb()
      .insert(assignmentAudiences)
      .values({ orgId: teacher.orgId, assignmentId: a!.id, audienceKind: 'batch', batchId: good.batchId });
    await getDb().insert(submissions).values({
      orgId: teacher.orgId,
      assignmentId: a!.id,
      studentId: good.studentId,
      status: 'submitted',
      submittedAt: new Date(Date.now() - 3 * DAY),
    });
  }
  await getDb().insert(grades).values([
    { orgId: teacher.orgId, studentId: behind.studentId, teacherId: teacher.userId, source: 'assignment', sourceId: 'smb_x1', title: 'Quiz-like', score: 3, maxScore: 10, gradedAt: new Date() },
    { orgId: teacher.orgId, studentId: good.studentId, teacherId: teacher.userId, source: 'assignment', sourceId: 'smb_x2', title: 'Quiz-like', score: 9, maxScore: 10, gradedAt: new Date() },
  ]);
  return { teacher, good, behind };
}

describe('falling-behind flags', () => {
  it('flags students with human reasons and resolves them when they recover', async () => {
    const { teacher, good, behind } = await world();
    actAs(teacher.user, { workspace: teacher.orgId });
    const ctx = await getTeacherContext();
    const r = await computeFlags({ orgId: teacher.orgId, teacherId: teacher.userId, features: ctx.features });
    expect(r.opened).toBeGreaterThanOrEqual(1);
    const overview = await studentsOverview(ctx);
    const rohan = overview.rows.find((x) => x.student.id === behind.studentId);
    expect(rohan?.flag?.reasons.map((x) => x.text)).toEqual(
      expect.arrayContaining(['2 missed deadlines', 'Average score 30% (below 60%)']),
    );
    expect(overview.rows.find((x) => x.student.id === good.studentId)?.flag?.reasons.map((x) => x.rule) ?? []).not.toContain(
      'missed_deadlines',
    );

    // Running again is idempotent (one live flag per student).
    await computeFlags({ orgId: teacher.orgId, teacherId: teacher.userId, features: ctx.features });
    const live = await getDb()
      .select()
      .from(studentFlags)
      .where(and(eq(studentFlags.studentId, behind.studentId), eq(studentFlags.status, 'open')));
    expect(live).toHaveLength(1);

    // Dismiss with a snooze keeps it hidden on recompute.
    expect(await dismissFlagAction({ flagId: live[0]!.id, snoozeDays: 7 })).toMatchObject({ ok: true });
    await computeFlags({ orgId: teacher.orgId, teacherId: teacher.userId, features: ctx.features });
    const [after] = await getDb().select().from(studentFlags).where(eq(studentFlags.id, live[0]!.id));
    expect(after).toMatchObject({ status: 'dismissed' });

    // Raising the thresholds so nobody qualifies resolves the flag.
    expect(
      await saveThresholdsAction({ attendancePct: 0, averagePct: 0, scoreDropPts: 100, inactiveDays: 90, flagAt: 20 }),
    ).toMatchObject({ ok: true });
    const [resolved] = await getDb().select().from(studentFlags).where(eq(studentFlags.id, live[0]!.id));
    expect(resolved).toMatchObject({ status: 'resolved' });
  });

  it('the compute job runs when on and is skipped when the feature is off', async () => {
    const { teacher } = await world();
    const registry = createJobRegistry(jobs);
    await enqueueRecompute(teacher.orgId, teacher.userId);
    await getDb().update(jobsTable).set({ runAt: new Date(Date.now() - 1000) });
    expect(await drainJobs(registry)).toMatchObject({ succeeded: 1 });

    await setTeacherFeatures(teacher.userId, ['assignments']);
    await getDb().insert(jobsTable).values({
      name: 'student_insights.compute',
      payload: { orgId: teacher.orgId, teacherId: teacher.userId },
      runAt: new Date(Date.now() - 1000),
      feature: 'student_insights',
      orgId: teacher.orgId,
      teacherId: teacher.userId,
    });
    expect(await drainJobs(registry)).toMatchObject({ skipped: 1 });
  });
});

describe('private notes', () => {
  it('are only visible to their author, never to students (API)', async () => {
    const { teacher, behind } = await world();
    actAs(teacher.user, { workspace: teacher.orgId });
    const added = await addNoteAction({ studentId: behind.studentId, text: SECRET });
    expect(added).toMatchObject({ ok: true });
    const noteId = added.ok ? added.data.id : '';
    expect(await updateNoteAction({ noteId, pinned: true })).toMatchObject({ ok: true });
    expect(await updateNoteAction({ noteId, text: '   ' })).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
    const profile = await studentProfile(await getTeacherContext(), behind.studentId);
    expect(profile.notes.map((n) => n.note.text)).toEqual([SECRET]);

    // The student can't call any notes action (teacher-only) …
    actAs(behind.user);
    expect(await addNoteAction({ studentId: behind.studentId, text: 'x' })).toMatchObject({ ok: false, error: { code: 'FORBIDDEN' } });
    expect(await deleteNoteAction({ noteId })).toMatchObject({ ok: false, error: { code: 'FORBIDDEN' } });
    // … and nothing a student can load carries the note.
    const sctx = await getStudentContext();
    const payload = JSON.stringify([await listStudentWork(sctx), await studentMarks(sctx)]);
    expect(payload).not.toContain(SECRET);

    // Another teacher can't read or change it, even with the id.
    const other = await makeTeacher({ features: FEATURES });
    actAs(other.user, { workspace: other.orgId });
    expect(await updateNoteAction({ noteId, text: 'hijack' })).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    expect(await listNotes(await getTeacherContext(), behind.studentId)).toEqual([]);
    expect(await addNoteAction({ studentId: behind.studentId, text: 'x' })).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
  });

  it('a student page never includes notes even for an assignment they can open', async () => {
    const { teacher, behind } = await world();
    actAs(teacher.user, { workspace: teacher.orgId });
    await addNoteAction({ studentId: behind.studentId, text: SECRET });
    actAs(behind.user);
    const sctx = await getStudentContext();
    const work = await listStudentWork(sctx);
    const detail = await studentAssignment(sctx, work[0]!.assignment.id);
    expect(JSON.stringify(detail)).not.toContain(SECRET);
  });
});

describe('student insights: gating and tenancy', () => {
  it('is blocked when off for the teacher', async () => {
    const { teacher, behind } = await world();
    await setTeacherFeatures(teacher.userId, ['assignments']);
    actAs(teacher.user, { workspace: teacher.orgId });
    expect(await addNoteAction({ studentId: behind.studentId, text: 'x' })).toMatchObject({
      ok: false,
      error: { code: 'FEATURE_DISABLED' },
    });
    await expect(studentsOverview(await getTeacherContext())).rejects.toMatchObject({ code: 'FEATURE_DISABLED' });
  });

  it('is blocked when the platform switch is off', async () => {
    const { teacher, behind } = await world();
    await platformOn(['student_insights'], 'off');
    try {
      actAs(teacher.user, { workspace: teacher.orgId });
      expect(await addNoteAction({ studentId: behind.studentId, text: 'x' })).toMatchObject({
        ok: false,
        error: { code: 'FEATURE_DISABLED' },
      });
    } finally {
      await platformOn(['student_insights'], 'on');
    }
  });

  it('another teacher can’t open a profile from another workspace', async () => {
    const a = await world();
    const b = await makeTeacher({ features: FEATURES });
    actAs(b.user, { workspace: b.orgId });
    await expect(studentProfile(await getTeacherContext(), a.behind.studentId)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect((await studentsOverview(await getTeacherContext())).rows).toEqual([]);
  });
});
