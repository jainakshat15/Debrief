import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createTestDb, type TestDb } from '@/lib/db/test-db';
import { conflict } from '@/lib/errors';
import { actAs, makeInstitute, makeStudent, makeTeacher, makeUser, platformOn } from '@/lib/testing';
import { addMember } from '@/lib/tenancy';
import { defineAction, formDataToObject } from '.';

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
  await platformOn(['scheduling', 'quizzes', 'content_library', 'student_portal']);
});
afterAll(async () => {
  await t.close();
});

const echo = defineAction({
  name: 'test.echo',
  auth: 'teacher',
  feature: 'scheduling',
  input: z.object({ title: z.string().min(1, 'Title is required'), n: z.coerce.number().int().optional() }),
  handler: async (input, ctx) => ({ title: input.title, orgId: ctx.orgId, n: input.n ?? null }),
});

describe('defineAction', () => {
  it('runs the handler for an entitled teacher', async () => {
    const teacher = await makeTeacher({ features: ['scheduling'] });
    actAs(teacher.user);
    const r = await echo({ title: 'Graphs II' });
    expect(r).toEqual({ ok: true, data: { title: 'Graphs II', orgId: teacher.orgId, n: null } });
  });

  it('requires a session', async () => {
    actAs(null);
    const r = await echo({ title: 'x' });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error.code).toBe('UNAUTHENTICATED');
      expect(r.error.requestId).toMatch(/^req_/);
    }
  });

  it('checks auth before validation (anonymous callers get no field errors)', async () => {
    actAs(null);
    const r = await echo({ title: '' });
    expect(!r.ok && r.error.code).toBe('UNAUTHENTICATED');
  });

  it('requires the teacher role', async () => {
    const user = await makeUser();
    actAs(user);
    const r = await echo({ title: 'x' });
    expect(!r.ok && r.error.code).toBe('FORBIDDEN');
  });

  it('blocks when the feature is not effective (not selected)', async () => {
    const teacher = await makeTeacher({ features: ['quizzes', 'content_library'] });
    actAs(teacher.user);
    const r = await echo({ title: 'x' });
    expect(r).toMatchObject({ ok: false, error: { code: 'FEATURE_DISABLED', feature: 'scheduling' } });
  });

  it('returns field errors for invalid input', async () => {
    const teacher = await makeTeacher({ features: ['scheduling'] });
    actAs(teacher.user);
    const r = await echo({ title: '' });
    expect(r).toMatchObject({
      ok: false,
      error: { code: 'VALIDATION', fieldErrors: { title: ['Title is required'] } },
    });
  });

  it('accepts FormData', async () => {
    const teacher = await makeTeacher({ features: ['scheduling'] });
    actAs(teacher.user);
    const fd = new FormData();
    fd.set('title', 'From a form');
    fd.set('n', '3');
    expect(await echo(fd)).toMatchObject({ ok: true, data: { title: 'From a form', n: 3 } });
  });

  it('maps AppErrors and hides unknown errors', async () => {
    const teacher = await makeTeacher({ features: ['scheduling'] });
    actAs(teacher.user);
    const conflicting = defineAction({
      name: 'test.conflict',
      auth: 'teacher',
      input: z.object({}),
      handler: async () => {
        throw conflict('Someone else changed this class.');
      },
    });
    expect(await conflicting({})).toMatchObject({
      ok: false,
      error: { code: 'CONFLICT', message: 'Someone else changed this class.' },
    });
    const crashing = defineAction({
      name: 'test.crash',
      auth: 'teacher',
      input: z.object({}),
      handler: async () => {
        throw new Error('duplicate key value violates unique constraint "users_email_uq"');
      },
    });
    const r = await crashing({});
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error.code).toBe('INTERNAL');
      expect(r.error.message).not.toMatch(/constraint/);
    }
  });

  it('student actions use the union of their teachers’ student-side features', async () => {
    const teacher = await makeTeacher({ features: ['quizzes', 'content_library', 'student_portal'] });
    const s = await makeStudent({ orgId: teacher.orgId, teacherId: teacher.userId });
    const takeQuiz = defineAction({
      name: 'test.takeQuiz',
      auth: 'student',
      feature: 'quizzes',
      input: z.object({}),
      handler: async (_input, ctx) => ctx.studentIds,
    });
    const schedule = defineAction({
      name: 'test.s',
      auth: 'student',
      feature: 'scheduling',
      input: z.object({}),
      handler: async () => 1,
    });
    actAs(s.user);
    expect(await takeQuiz({})).toEqual({ ok: true, data: [s.studentId] });
    expect(await schedule({})).toMatchObject({ ok: false, error: { code: 'FEATURE_DISABLED' } });
  });

  it('institute-admin actions require owner/admin of the workspace in the input', async () => {
    const owner = await makeTeacher();
    const inst = await makeInstitute(owner.userId);
    const teacher = await makeTeacher();
    await addMember(inst.orgId, teacher.userId, 'teacher');
    const rename = defineAction({
      name: 'test.rename',
      auth: 'institute-admin',
      input: z.object({ orgId: z.string(), name: z.string() }),
      handler: async (input, ctx) => ({ orgId: ctx.orgId, role: ctx.role, name: input.name }),
    });
    actAs(owner.user);
    expect(await rename({ orgId: inst.orgId, name: 'New' })).toMatchObject({
      ok: true,
      data: { role: 'owner' },
    });
    actAs(teacher.user);
    expect(await rename({ orgId: inst.orgId, name: 'New' })).toMatchObject({
      ok: false,
      error: { code: 'NOT_FOUND' },
    });
  });

  it('admin actions are invisible to non-admins', async () => {
    const adminOnly = defineAction({
      name: 'test.admin',
      auth: 'admin',
      input: z.object({}),
      handler: async () => 'ok',
    });
    const user = await makeUser();
    actAs(user);
    expect(await adminOnly({})).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    const admin = await makeUser({ platformRole: 'admin' });
    actAs(admin);
    expect(await adminOnly({})).toEqual({ ok: true, data: 'ok' });
  });
});

describe('formDataToObject', () => {
  it('handles repeated and [] keys and skips Next internals', () => {
    const fd = new FormData();
    fd.append('a', '1');
    fd.append('a', '2');
    fd.append('tags[]', 'x');
    fd.append('$ACTION_ID_abc', '');
    expect(formDataToObject(fd)).toEqual({ a: ['1', '2'], tags: ['x'] });
  });
});
