import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  aiUsage,
  auditLog,
  classes,
  jobs,
  platformFeatures,
  pricingSettings,
  usageEvents,
  users,
} from '@/db/schema';
import { teacherMonthlyCost } from '@/lib/billing';
import { getAdminContext, getStudentContext, getTeacherContext } from '@/lib/context';
import { getDb } from '@/lib/db';
import { createTestDb, type TestDb } from '@/lib/db/test-db';
import { AppError } from '@/lib/errors';
import { actAs, makeStudent, makeTeacher, makeUser, platformOn } from '@/lib/testing';
import { track } from '@/lib/usage';
import {
  previewFeatureChangeAction,
  retryJobAction,
  setFeatureStatusAction,
  setUserAdminAction,
} from './actions';
import { USAGE_EVENTS } from './constants';
import { csvCell, toCsv } from './format';
import { resolveRange } from './range';
import { usageFilterSchema } from './schemas';
import {
  assertWithinAiBudget,
  checkAiBudget,
  setTeacherBudget,
  setTierActive,
  updateAiBudget,
} from './server/ai';
import { teachersCsv, studentsCsv } from './server/csv';
import { previewFeatureChange, setFeatureBeta, setFeaturePrices, setFeatureStatus } from './server/features';
import { cancelJob } from './server/jobs';
import { getModelCatalog, parseModelList, resetModelCache } from './server/models';
import { revenueTotals } from './server/pricing';
import { setUserAdmin, setUserSuspended } from './server/users';
import { teacherStudents, teacherUsage } from './server/usage';

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
});
afterAll(async () => {
  await t.close();
});
beforeEach(async () => {
  await getDb().delete(platformFeatures);
});
afterEach(() => actAs(null));

async function admin() {
  const user = await makeUser({ platformRole: 'admin', name: 'Admin' });
  actAs(user);
  return { user, ctx: await getAdminContext() };
}

describe('feature super toggle', () => {
  it('cascades off → teacher and students lose it (dependants too), data kept, on restores', async () => {
    const teacher = await makeTeacher({
      features: ['scheduling', 'recording', 'summaries', 'student_portal'],
    });
    const student = await makeStudent({ orgId: teacher.orgId, teacherId: teacher.userId });
    await platformOn();
    await track({ kind: 'teacher', userId: teacher.userId, orgId: teacher.orgId }, 'summaries.shared');
    const { ctx } = await admin();

    const impact = await previewFeatureChange({ key: 'recording', status: 'off' });
    expect(impact.affectedKeys).toEqual(
      expect.arrayContaining(['recording', 'summaries', 'attendance', 'class_qa']),
    );
    expect(impact).toMatchObject({ teachersLosing: 1, studentsLosing: 1 });
    expect(impact.studentLosses.map((l) => l.key)).toContain('summaries');

    await setFeatureStatus(ctx, { key: 'recording', status: 'off' });
    actAs(teacher.user);
    const off = await getTeacherContext();
    expect(off.features.has('recording')).toBe(false);
    expect(off.features.has('summaries')).toBe(false);
    expect(off.features.has('scheduling')).toBe(true);
    actAs(student.user);
    expect((await getStudentContext()).features.has('summaries')).toBe(false);
    // Data and the teacher's selection are kept.
    const events = await getDb().select().from(usageEvents).where(eq(usageEvents.teacherId, teacher.userId));
    expect(events).toHaveLength(1);

    actAs((await admin()).user);
    await setFeatureStatus(await getAdminContext(), { key: 'recording', status: 'on' });
    actAs(teacher.user);
    const on = await getTeacherContext();
    expect(on.features.has('recording')).toBe(true);
    expect(on.features.has('summaries')).toBe(true);
    actAs(student.user);
    expect((await getStudentContext()).features.has('summaries')).toBe(true);

    const audits = await getDb().select().from(auditLog).where(eq(auditLog.action, 'feature.status_changed'));
    expect(audits.map((a) => a.diff)).toEqual(
      expect.arrayContaining([{ status: { from: 'on', to: 'off' } }, { status: { from: 'off', to: 'on' } }]),
    );
  });

  it('beta allow-list: only listed teachers and workspaces get the feature', async () => {
    const a = await makeTeacher({ features: ['assistant'] });
    const b = await makeTeacher({ features: ['assistant'] });
    const c = await makeTeacher({ features: ['assistant'] });
    await platformOn();
    const { ctx } = await admin();
    await setFeatureBeta(ctx, { key: 'assistant', userIds: [a.userId], orgIds: [c.orgId] });
    const impact = await previewFeatureChange({ key: 'assistant', status: 'beta' });
    expect(impact.teachersLosing).toBe(1); // b
    await setFeatureStatus(ctx, { key: 'assistant', status: 'beta' });
    for (const [who, expected] of [
      [a, true],
      [b, false],
      [c, true],
    ] as const) {
      actAs(who.user);
      expect((await getTeacherContext()).features.has('assistant')).toBe(expected);
    }
    // Widening to "on" gains the one excluded teacher.
    actAs((await admin()).user);
    expect((await previewFeatureChange({ key: 'assistant', status: 'on' })).teachersGaining).toBe(1);
  });

  it('rejects unknown beta teachers and non-admin callers', async () => {
    await platformOn();
    const { ctx } = await admin();
    await expect(
      setFeatureBeta(ctx, { key: 'assistant', userIds: ['usr_doesnotexist'], orgIds: [] }),
    ).rejects.toMatchObject({
      code: 'VALIDATION',
    });
    const teacher = await makeTeacher({ features: [] });
    actAs(teacher.user);
    const res = await setFeatureStatusAction({ key: 'quizzes', status: 'off' });
    expect(res).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    const preview = await previewFeatureChangeAction({ key: 'quizzes', status: 'off' });
    expect(preview.ok).toBe(false);
    actAs(null);
    expect((await setFeatureStatusAction({ key: 'quizzes', status: 'off' })).ok).toBe(false);
  });
});

describe('pricing', () => {
  it('a price change changes the teacher’s monthly cost and projected revenue', async () => {
    const teacher = await makeTeacher({ features: ['quizzes', 'content_library'] });
    await platformOn();
    const before = await teacherMonthlyCost(teacher.userId);
    const revBefore = await revenueTotals();
    const { ctx } = await admin();
    await setFeaturePrices(ctx, [{ key: 'quizzes', priceRupees: 500 }]);
    const after = await teacherMonthlyCost(teacher.userId);
    expect(after.lines.find((l) => l.key === 'quizzes')?.pricePaise).toBe(50_000);
    // Everything they use was free, so there was no base fee either; the first paid feature brings it in.
    expect(before.totalPaise).toBe(0);
    expect(after.totalPaise).toBe(50_000 + after.basePaise);
    expect(after.basePaise).toBeGreaterThan(0);
    const revAfter = await revenueTotals();
    expect(revAfter.featuresPaise).toBeGreaterThan(revBefore.featuresPaise);
    const audits = await getDb().select().from(auditLog).where(eq(auditLog.action, 'feature.price_changed'));
    expect(audits.some((a) => a.targetId === 'quizzes')).toBe(true);
  });
});

describe('admins and accounts', () => {
  it('protects the last platform admin', async () => {
    await getDb().update(users).set({ platformRole: null });
    const { user, ctx } = await admin();
    await expect(setUserAdmin(ctx, { userId: user.id, admin: false })).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    await expect(setUserSuspended(ctx, { userId: user.id, suspended: true })).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    const other = await makeUser({ name: 'Second' });
    const res = await setUserAdminAction({ userId: other.id, admin: true });
    expect(res.ok).toBe(true);
    await setUserAdmin(ctx, { userId: user.id, admin: false });
    const [row] = await getDb().select().from(users).where(eq(users.id, user.id));
    expect(row?.platformRole).toBeNull();
  });

  it('suspending signs the user out of everything', async () => {
    const { ctx } = await admin();
    const teacher = await makeTeacher({ features: [] });
    await setUserSuspended(ctx, { userId: teacher.userId, suspended: true });
    actAs(teacher.user);
    await expect(getTeacherContext()).rejects.toBeInstanceOf(AppError);
  });
});

describe('usage aggregation', () => {
  it('counts students, activity, classes, recordings and AI per teacher', async () => {
    const teacher = await makeTeacher({ features: ['scheduling', 'quizzes', 'content_library'] });
    const s1 = await makeStudent({ orgId: teacher.orgId, teacherId: teacher.userId });
    const s2 = await makeStudent({ orgId: teacher.orgId, teacherId: teacher.userId, batchId: s1.batchId });
    await platformOn();
    const db = getDb();
    const tctx = { kind: 'teacher' as const, userId: teacher.userId, orgId: teacher.orgId };
    await track(tctx, USAGE_EVENTS.classRecorded, {}, { quantity: 60 });
    await track(tctx, USAGE_EVENTS.classRecorded, {}, { quantity: 45 });
    await track(
      { kind: 'student', userId: s1.userId },
      USAGE_EVENTS.quizSubmitted,
      {},
      { orgId: teacher.orgId, teacherId: teacher.userId },
    );
    await track(
      { kind: 'student', userId: s1.userId },
      USAGE_EVENTS.attended,
      {},
      { orgId: teacher.orgId, teacherId: teacher.userId, quantity: 50 },
    );
    await db
      .insert(classes)
      .values({ orgId: teacher.orgId, teacherId: teacher.userId, title: 'Graphs', startsAt: new Date() });
    await db.insert(aiUsage).values([
      {
        userId: teacher.userId,
        orgId: teacher.orgId,
        teacherId: teacher.userId,
        feature: 'summaries',
        task: 'x',
        taskKind: 'generate',
        tier: 'standard',
        model: 'm/a',
        provider: 'fake',
        totalTokens: 1000,
        costMicroUsd: 2_500_000,
        status: 'ok',
      },
      {
        userId: teacher.userId,
        orgId: teacher.orgId,
        teacherId: teacher.userId,
        feature: 'quizzes',
        task: 'y',
        taskKind: 'generate',
        tier: 'standard',
        model: 'm/b',
        provider: 'fake',
        totalTokens: 500,
        costMicroUsd: 500_000,
        status: 'ok',
      },
    ]);
    const range = resolveRange({ range: '7d' });
    const { rows } = await teacherUsage(range, {
      sort: 'aiCost',
      dir: 'desc',
      teacher: teacher.userId,
      limit: 10,
      offset: 0,
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      students: 2,
      activeStudents: 1,
      classes: 1,
      classesRecorded: 2,
      recordingMinutes: 105,
      aiTokens: 1500,
      aiCostMicroUsd: 3_000_000,
      featuresSelected: 3,
    });
    expect(rows[0]?.monthlyPricePaise).toBe((await teacherMonthlyCost(teacher.userId)).totalPaise);

    const students = await teacherStudents(teacher.userId, range, { limit: 10, offset: 0 });
    expect(students.total).toBe(2);
    const first = students.rows.find((r) => r.userId === s1.userId);
    expect(first).toMatchObject({ quizzes: 1, classesAttended: 1, minutesInClass: 50 });
    expect(students.rows.find((r) => r.userId === s2.userId)).toMatchObject({ events: 0 });

    // CSV export
    const filter = usageFilterSchema.parse({ range: '7d', teacher: teacher.userId });
    const csv = await teachersCsv(range, { ...filter, teacher: undefined, q: teacher.user.email });
    const lines = csv.trim().split('\r\n');
    expect(lines[0]).toContain('teacher_id,name,email,students');
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain(teacher.userId);
    expect(lines[1]).toContain('3.0000'); // AI cost in USD
    const sCsv = await studentsCsv(teacher.userId, range, filter);
    expect(sCsv.trim().split('\r\n')).toHaveLength(3);
  });

  it('escapes CSV cells and neutralises formulas', () => {
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell(-3)).toBe('-3');
    expect(toCsv(['a'], [[1], [null]])).toBe('a\r\n1\r\n\r\n');
  });
});

describe('AI tiers and budgets', () => {
  it('keeps at least one tier available', async () => {
    const { ctx } = await admin();
    await setTierActive(ctx, { key: 'economy', active: false });
    await setTierActive(ctx, { key: 'premium', active: false });
    await expect(setTierActive(ctx, { key: 'standard', active: false })).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    await setTierActive(ctx, { key: 'economy', active: true });
    await setTierActive(ctx, { key: 'premium', active: true });
  });

  it('warns near the cap and stops at it (LIMIT_REACHED)', async () => {
    const teacher = await makeTeacher({ features: [] });
    const { ctx } = await admin();
    await getDb().insert(pricingSettings).values({ id: 'default' }).onConflictDoNothing();
    await updateAiBudget(ctx, { defaultUsd: 10, warnPct: 80 });
    expect((await checkAiBudget(teacher.userId)).state).toBe('ok');
    await getDb().insert(aiUsage).values({
      teacherId: teacher.userId,
      userId: teacher.userId,
      feature: 'summaries',
      task: 'x',
      taskKind: 'generate',
      tier: 'standard',
      model: 'm',
      provider: 'fake',
      costMicroUsd: 8_500_000,
      status: 'ok',
    });
    expect((await checkAiBudget(teacher.userId)).state).toBe('warning');
    await setTeacherBudget(ctx, { userId: teacher.userId, usd: 5 });
    expect((await checkAiBudget(teacher.userId)).state).toBe('over');
    await expect(assertWithinAiBudget(teacher.userId)).rejects.toMatchObject({ code: 'LIMIT_REACHED' });
    await setTeacherBudget(ctx, { userId: teacher.userId, usd: 0 });
    expect((await checkAiBudget(teacher.userId)).state).toBe('no_cap');
    await setTeacherBudget(ctx, { userId: teacher.userId, usd: null });
    expect((await checkAiBudget(teacher.userId)).state).toBe('warning');
  });

  it('parses the OpenRouter model list and falls back gracefully', async () => {
    const parsed = parseModelList({
      data: [
        {
          id: 'a/one',
          name: 'One',
          context_length: 1000,
          pricing: { prompt: '0.000001', completion: '0.000002' },
          supported_parameters: ['tools'],
        },
        { nope: true },
      ],
    });
    expect(parsed).toEqual([
      expect.objectContaining({
        id: 'a/one',
        promptPrice: 0.000001,
        completionPrice: 0.000002,
        supportsTools: true,
      }),
    ]);
    resetModelCache();
    const ok = await getModelCatalog({
      fetchImpl: async () =>
        new Response(JSON.stringify({ data: [{ id: 'x/y', pricing: { prompt: '0', completion: '0' } }] })),
    });
    expect(ok).toMatchObject({ source: 'openrouter', error: null });
    const stale = await getModelCatalog({
      force: true,
      fetchImpl: async () => new Response('down', { status: 503 }),
    });
    expect(stale.source).toBe('cache');
    expect(stale.models[0]?.id).toBe('x/y');
    resetModelCache();
    const none = await getModelCatalog({
      fetchImpl: async () => {
        throw new Error('offline');
      },
    });
    expect(none.source).toBe('builtin');
    expect(none.error).toMatch(/built-in/);
    expect(none.models.length).toBeGreaterThan(3);
    resetModelCache();
  });
});

describe('jobs', () => {
  it('retries dead jobs and cancels waiting ones, audited', async () => {
    const { ctx } = await admin();
    const [dead] = await getDb()
      .insert(jobs)
      .values({ name: 'platform.send_email', payload: {}, status: 'dead', attempts: 5, maxAttempts: 5 })
      .returning();
    const [waiting] = await getDb()
      .insert(jobs)
      .values({ name: 'platform.send_email', payload: {}, status: 'failed', attempts: 1 })
      .returning();
    if (!dead || !waiting) throw new Error('insert failed');
    expect((await retryJobAction({ jobId: dead.id })).ok).toBe(true);
    const [after] = await getDb().select().from(jobs).where(eq(jobs.id, dead.id));
    expect(after).toMatchObject({ status: 'queued', maxAttempts: 6 });
    await cancelJob(ctx, { jobId: waiting.id });
    await expect(cancelJob(ctx, { jobId: waiting.id })).rejects.toMatchObject({ code: 'CONFLICT' });
    const audits = await getDb().select().from(auditLog).where(eq(auditLog.targetType, 'job'));
    expect(audits.map((a) => a.action).sort()).toEqual(['job.cancelled', 'job.retried']);
  });
});

describe('admin password reset (review #18)', () => {
  it('links to the reset-password page', async () => {
    const { clearOutbox, getOutbox } = await import('@/lib/email');
    const { sendPasswordReset } = await import('./server/users');
    const admin = await makeUser({ platformRole: 'admin' });
    const person = await makeUser({ email: 'forgetful@example.com' });
    clearOutbox();
    actAs(admin);
    await sendPasswordReset(await getAdminContext(), { userId: person.id });
    const sent = getOutbox().find((e) => e.to.includes('forgetful@example.com'));
    expect(sent).toBeDefined();
    const text = JSON.stringify(sent);
    expect(text).toContain(encodeURIComponent('/reset-password'));
    expect(text).not.toMatch(/%2Freset(?!-password)/);
  });
});

describe('billing consistency (review, low)', () => {
  it("a feature switched off on the platform isn't in the teacher's monthly cost (same as the admin's figure)", async () => {
    const { monthlyPriceFor } = await import('./server/pricing');
    await platformOn();
    const teacher = await makeTeacher({ features: ['content_library', 'quizzes'] });
    const before = await teacherMonthlyCost(teacher.userId);
    expect(before.lines.map((l) => l.key)).toContain('quizzes');
    await platformOn(['quizzes'], 'off');
    const after = await teacherMonthlyCost(teacher.userId);
    expect(after.lines.map((l) => l.key)).not.toContain('quizzes');
    expect((await monthlyPriceFor([teacher.userId])).get(teacher.userId)).toBe(after.totalPaise);
    await platformOn(['quizzes'], 'on');
  });
});
