import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { files, grades, notifications, orgFeaturePolicies, submissions } from '@/db/schema';
import { getDb } from '@/lib/db';
import { createTestDb, type TestDb } from '@/lib/db/test-db';
import type { FeatureKey } from '@/lib/features/keys';
import { actAs, makeInstitute, makeStudent, makeTeacher, platformOn } from '@/lib/testing';
import { addMember, createBatch, setTeacherFeatures } from '@/lib/tenancy';
import {
  bulkGradeAction,
  extendDeadlineAction,
  gradeSubmissionAction,
  remindStudentsAction,
  requestSubmissionUploadAction,
  returnSubmissionAction,
  saveAssignmentAction,
  submitWorkAction,
} from './actions';
import { canReadFile } from './file-access';
import type { AssignmentFieldsInput } from './schemas';
import { gradingQueue } from './server/grading';
import { listStudentWork } from './server/student';
import { getTeacherContext, getStudentContext } from '@/lib/context';

const FEATURES: FeatureKey[] = ['assignments', 'notifications', 'student_portal'];
const HOUR = 3_600_000;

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
  const s1 = await makeStudent({ orgId: teacher.orgId, teacherId: teacher.userId, name: 'Sneha Iyer' });
  const s2 = await makeStudent({ orgId: teacher.orgId, teacherId: teacher.userId, batchId: s1.batchId, name: 'Aarav Patel' });
  return { teacher, s1, s2, batchId: s1.batchId };
}

function fields(batchId: string, extra: Partial<AssignmentFieldsInput> = {}): AssignmentFieldsInput {
  return {
    title: 'Implement Dijkstra with a heap',
    instructions: 'Use a binary heap.',
    batchIds: [batchId],
    dueAt: new Date(Date.now() + 48 * HOUR),
    marks: 20,
    remindBeforeHours: 24,
    ...extra,
  };
}

async function create(teacher: { user: { id: string; name: string; email: string }; orgId: string }, f: AssignmentFieldsInput) {
  actAs(teacher.user, { workspace: teacher.orgId });
  const r = await saveAssignmentAction({ share: true, fields: f });
  if (!r.ok) throw new Error(`save failed: ${JSON.stringify(r.error)}`);
  return r.data.id;
}

async function submissionOf(assignmentId: string, studentId: string) {
  const [row] = await getDb()
    .select()
    .from(submissions)
    .where(and(eq(submissions.assignmentId, assignmentId), eq(submissions.studentId, studentId)));
  return row;
}

describe('assignments: happy path', () => {
  it('share → submit → grade, with notifications and the marks ledger', async () => {
    const { teacher, s1, batchId } = await world();
    const id = await create(teacher, fields(batchId));
    const shared = await getDb().select().from(notifications).where(eq(notifications.userId, s1.userId));
    expect(shared.map((n) => n.type)).toContain('assignments.shared');

    actAs(s1.user);
    const work = await listStudentWork(await getStudentContext());
    expect(work.map((w) => w.assignment.id)).toContain(id);
    const sub = await submitWorkAction({ assignmentId: id, text: 'heapq with (dist, node) pairs' });
    expect(sub).toMatchObject({ ok: true, data: { late: false } });
    expect(await submitWorkAction({ assignmentId: id, text: 'second try' })).toMatchObject({ ok: true });

    actAs(teacher.user, { workspace: teacher.orgId });
    const queue = await gradingQueue(await getTeacherContext());
    const item = queue.find((q) => q.assignmentId === id);
    expect(item).toMatchObject({ studentName: 'Sneha Iyer', late: false });
    const row = await submissionOf(id, s1.studentId);
    expect(row).toMatchObject({ attempts: 2, text: 'second try' });
    const graded = await gradeSubmissionAction({ submissionId: row!.id, score: 18, feedback: 'Clean code.' });
    expect(graded).toMatchObject({ ok: true, data: { score: 18, marks: 20 } });
    expect(await gradeSubmissionAction({ submissionId: row!.id, score: 21 })).toMatchObject({
      ok: false,
      error: { code: 'VALIDATION' },
    });

    const ledger = await getDb().select().from(grades).where(eq(grades.sourceId, row!.id));
    expect(ledger).toMatchObject([{ score: 18, maxScore: 20, source: 'assignment' }]);
    const notes = await getDb().select().from(notifications).where(eq(notifications.userId, s1.userId));
    expect(notes.map((n) => n.type)).toContain('assignments.graded');

    actAs(s1.user);
    expect(await submitWorkAction({ assignmentId: id, text: 'third' })).toMatchObject({
      ok: false,
      error: { code: 'CONFLICT' },
    });
  });

  it('returning work lets the student hand it in again and clears the grade', async () => {
    const { teacher, s1, batchId } = await world();
    const id = await create(teacher, fields(batchId));
    actAs(s1.user);
    await submitWorkAction({ assignmentId: id, text: 'v1' });
    actAs(teacher.user, { workspace: teacher.orgId });
    const row = await submissionOf(id, s1.studentId);
    await gradeSubmissionAction({ submissionId: row!.id, score: 5 });
    expect(await returnSubmissionAction({ submissionId: row!.id, feedback: 'Add the complexity.' })).toMatchObject({ ok: true });
    expect(await getDb().select().from(grades).where(eq(grades.sourceId, row!.id))).toHaveLength(0);
    actAs(s1.user);
    expect(await submitWorkAction({ assignmentId: id, text: 'v2' })).toMatchObject({ ok: true });
    expect(await submissionOf(id, s1.studentId)).toMatchObject({ status: 'submitted', text: 'v2' });
  });

  it('reminds only students who haven’t handed in', async () => {
    const { teacher, s1, s2, batchId } = await world();
    const id = await create(teacher, fields(batchId));
    actAs(s1.user);
    await submitWorkAction({ assignmentId: id, text: 'done' });
    actAs(teacher.user, { workspace: teacher.orgId });
    expect(await remindStudentsAction({ assignmentId: id })).toMatchObject({ ok: true, data: { reminded: 1, owing: 1 } });
    const r = await getDb().select().from(notifications).where(eq(notifications.userId, s2.userId));
    expect(r.map((n) => n.type)).toContain('assignments.reminder');
  });

  it('bulk grading skips work that isn’t handed in', async () => {
    const { teacher, s1, s2, batchId } = await world();
    const id = await create(teacher, fields(batchId));
    actAs(s1.user);
    await submitWorkAction({ assignmentId: id, text: 'a' });
    actAs(teacher.user, { workspace: teacher.orgId });
    await extendDeadlineAction({ assignmentId: id, studentId: s2.studentId, dueAt: new Date(Date.now() + 96 * HOUR) });
    const a = await submissionOf(id, s1.studentId);
    const b = await submissionOf(id, s2.studentId);
    expect(await bulkGradeAction({ submissionIds: [a!.id, b!.id], score: 20 })).toMatchObject({
      ok: true,
      data: { graded: 1, skipped: 1 },
    });
  });
});

describe('assignments: late policy and extensions', () => {
  it('marks late work and applies the penalty to the grade', async () => {
    const { teacher, s1, batchId } = await world();
    const id = await create(
      teacher,
      fields(batchId, { dueAt: new Date(Date.now() - HOUR), allowLate: true, latePenaltyPct: 20, lateUntil: null }),
    );
    actAs(s1.user);
    expect(await submitWorkAction({ assignmentId: id, text: 'late' })).toMatchObject({ ok: true, data: { late: true } });
    actAs(teacher.user, { workspace: teacher.orgId });
    const row = await submissionOf(id, s1.studentId);
    expect(row).toMatchObject({ late: true, penaltyPct: 20 });
    expect(await gradeSubmissionAction({ submissionId: row!.id, score: 10 })).toMatchObject({ ok: true, data: { score: 8 } });
  });

  it('refuses work after the deadline unless the student has an extension', async () => {
    const { teacher, s1, s2, batchId } = await world();
    const id = await create(teacher, fields(batchId, { dueAt: new Date(Date.now() - HOUR) }));
    actAs(s1.user);
    expect(await submitWorkAction({ assignmentId: id, text: 'x' })).toMatchObject({ ok: false, error: { code: 'CONFLICT' } });
    actAs(teacher.user, { workspace: teacher.orgId });
    expect(
      await extendDeadlineAction({ assignmentId: id, studentId: s2.studentId, dueAt: new Date(Date.now() + 24 * HOUR) }),
    ).toMatchObject({ ok: true });
    actAs(s2.user);
    expect(await submitWorkAction({ assignmentId: id, text: 'x' })).toMatchObject({ ok: true, data: { late: false } });
  });
});

describe('assignments: file limits', () => {
  it('checks size and type before handing out an upload URL and again on submit', async () => {
    const { teacher, s1, batchId } = await world();
    const id = await create(teacher, fields(batchId, { maxFiles: 1, maxFileMb: 1, fileKinds: ['pdf'] }));
    actAs(s1.user);
    expect(
      await requestSubmissionUploadAction({ assignmentId: id, filename: 'big.pdf', mimeType: 'application/pdf', sizeBytes: 2 * 1024 * 1024 }),
    ).toMatchObject({ ok: false, error: { code: 'VALIDATION', fieldErrors: { file: [expect.stringMatching(/larger than 1 MB/)] } } });
    expect(
      await requestSubmissionUploadAction({ assignmentId: id, filename: 'pic.png', mimeType: 'image/png', sizeBytes: 100 }),
    ).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
    const ok = await requestSubmissionUploadAction({ assignmentId: id, filename: 'ok.pdf', mimeType: 'application/pdf', sizeBytes: 100 });
    expect(ok).toMatchObject({ ok: true });
    // Two ready files exceed maxFiles = 1.
    const make = async () =>
      (
        await getDb()
          .insert(files)
          .values({ orgId: teacher.orgId, ownerId: s1.userId, provider: 'local-fs', storageKey: `k/${Math.random()}`, filename: 'a.pdf', mimeType: 'application/pdf', sizeBytes: 10, purpose: 'submission', status: 'ready', feature: 'assignments' })
          .returning({ id: files.id })
      )[0]!.id;
    const f1 = await make();
    const f2 = await make();
    expect(await submitWorkAction({ assignmentId: id, fileIds: [f1, f2] })).toMatchObject({
      ok: false,
      error: { code: 'VALIDATION', fieldErrors: { file: [expect.stringMatching(/up to 1 file/)] } },
    });
    expect(await submitWorkAction({ assignmentId: id, fileIds: [f1] })).toMatchObject({ ok: true });

    // The teacher may read the submitted file; another teacher may not.
    const other = await makeTeacher({ features: FEATURES });
    const req = (userId: string) => ({
      file: { id: f1, orgId: teacher.orgId, ownerId: s1.userId, purpose: 'submission', feature: 'assignments' },
      viewer: { userId, isPlatformAdmin: false },
    });
    expect(await canReadFile(req(teacher.userId))).toBe(true);
    expect(await canReadFile(req(other.userId))).toBe(false);
  });
});

describe('assignments: gating', () => {
  it('is blocked when the teacher hasn’t picked the feature', async () => {
    const teacher = await makeTeacher({ features: ['notifications'] });
    actAs(teacher.user, { workspace: teacher.orgId });
    expect(await saveAssignmentAction({ share: false, fields: { title: 'x' } })).toMatchObject({
      ok: false,
      error: { code: 'FEATURE_DISABLED' },
    });
  });

  it('is blocked when the platform switch is off, and students lose access too', async () => {
    const { teacher, s1, batchId } = await world();
    const id = await create(teacher, fields(batchId));
    await platformOn(['assignments'], 'off');
    try {
      actAs(teacher.user, { workspace: teacher.orgId });
      expect(await saveAssignmentAction({ share: false, fields: { title: 'x' } })).toMatchObject({
        ok: false,
        error: { code: 'FEATURE_DISABLED' },
      });
      actAs(s1.user);
      expect(await submitWorkAction({ assignmentId: id, text: 'x' })).toMatchObject({
        ok: false,
        error: { code: 'FEATURE_DISABLED' },
      });
    } finally {
      await platformOn(['assignments'], 'on');
    }
  });

  it('is blocked when the institute doesn’t allow it', async () => {
    const owner = await makeTeacher({ features: FEATURES });
    const inst = await makeInstitute(owner.userId);
    const teacher = await makeTeacher({ features: FEATURES });
    await addMember(inst.orgId, teacher.userId, 'teacher');
    await getDb().insert(orgFeaturePolicies).values({ orgId: inst.orgId, featureKey: 'assignments', allowed: false });
    actAs(teacher.user, { workspace: inst.orgId });
    expect(await saveAssignmentAction({ share: false, fields: { title: 'x' } })).toMatchObject({
      ok: false,
      error: { code: 'FEATURE_DISABLED' },
    });
    // Still available in the teacher's own workspace.
    actAs(teacher.user, { workspace: teacher.orgId });
    expect(await saveAssignmentAction({ share: false, fields: { title: 'x' } })).toMatchObject({ ok: true });
  });

  it('hides a teacher’s assignments from students when that teacher turns the feature off', async () => {
    const { teacher, s1, batchId } = await world();
    const id = await create(teacher, fields(batchId));
    await setTeacherFeatures(teacher.userId, ['notifications', 'student_portal']);
    actAs(s1.user);
    expect(await submitWorkAction({ assignmentId: id, text: 'x' })).toMatchObject({ ok: false, error: { code: 'FEATURE_DISABLED' } });
    await setTeacherFeatures(teacher.userId, FEATURES);
    expect(await submitWorkAction({ assignmentId: id, text: 'x' })).toMatchObject({ ok: true });
  });
});

describe('assignments: tenant isolation', () => {
  it('other teachers and their students can’t reach an assignment', async () => {
    const a = await world();
    const id = await create(a.teacher, fields(a.batchId));
    const b = await world();

    actAs(b.teacher.user, { workspace: b.teacher.orgId });
    expect(await remindStudentsAction({ assignmentId: id })).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    expect(await saveAssignmentAction({ id, share: false, fields: fields(b.batchId) })).toMatchObject({
      ok: false,
      error: { code: 'NOT_FOUND' },
    });
    // Can't target another workspace's batch.
    expect(await saveAssignmentAction({ share: false, fields: fields(a.batchId) })).toMatchObject({
      ok: false,
      error: { code: 'NOT_FOUND' },
    });

    actAs(b.s1.user);
    expect(await submitWorkAction({ assignmentId: id, text: 'x' })).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    expect((await listStudentWork(await getStudentContext())).map((w) => w.assignment.id)).not.toContain(id);
  });

  it('a student outside the audience batch can’t see it', async () => {
    const { teacher, batchId } = await world();
    const id = await create(teacher, fields(batchId));
    const { batchId: otherBatch } = await createBatch({ orgId: teacher.orgId, name: 'Other batch', teacherId: teacher.userId });
    const outsider = await makeStudent({ orgId: teacher.orgId, teacherId: teacher.userId, batchId: otherBatch });
    actAs(outsider.user);
    expect(await submitWorkAction({ assignmentId: id, text: 'x' })).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
  });
});
