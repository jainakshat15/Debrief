import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { orgFeaturePolicies, platformFeatures } from '@/db/schema';
import { getStudentContext, getTeacherContext, requireStudentFeature } from '@/lib/context';
import { getDb } from '@/lib/db';
import { createTestDb, type TestDb } from '@/lib/db/test-db';
import { AppError } from '@/lib/errors';
import { actAs, makeInstitute, makeStudent, makeTeacher, platformOn, setBeta } from '@/lib/testing';
import { addMember, setTeacherFeatures } from '@/lib/tenancy';
import {
  isEnabled,
  isFeatureEnabledFor,
  requireFeature,
  studentFeaturesFor,
  validateTeacherSelection,
} from './engine';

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

describe('feature engine on the database', () => {
  it('resolves the three switches for a teacher in their personal workspace', async () => {
    const teacher = await makeTeacher({ features: ['scheduling', 'recording', 'summaries'] });
    await platformOn(['scheduling', 'recording']);
    actAs(teacher.user);
    const ctx = await getTeacherContext();
    expect(ctx.orgId).toBe(teacher.orgId);
    expect([...ctx.features].sort()).toEqual(['recording', 'scheduling']);
    expect(ctx.featureResolution.states.summaries.reason).toBe('platform_off');
    expect(isEnabled(ctx, 'scheduling')).toBe(true);
    expect(() => requireFeature(ctx, 'summaries')).toThrowError(AppError);
    expect(ctx.aiTier.key).toBe('standard');
  });

  it('applies institute policy and the active workspace cookie', async () => {
    const teacher = await makeTeacher({ features: ['scheduling', 'quizzes', 'content_library'] });
    const inst = await makeInstitute(teacher.userId);
    await addMember(inst.orgId, teacher.userId, 'teacher');
    await platformOn();
    await getDb()
      .insert(orgFeaturePolicies)
      .values({ orgId: inst.orgId, featureKey: 'quizzes', allowed: false });

    actAs(teacher.user, { workspace: inst.orgId });
    const inInstitute = await getTeacherContext();
    expect(inInstitute.orgId).toBe(inst.orgId);
    expect(inInstitute.features.has('quizzes')).toBe(false);
    expect(inInstitute.featureResolution.states.quizzes.reason).toBe('institute_blocked');

    actAs(teacher.user, { workspace: teacher.orgId });
    expect((await getTeacherContext()).features.has('quizzes')).toBe(true);
  });

  it('ignores a forged workspace cookie and falls back to the personal workspace', async () => {
    const teacher = await makeTeacher({ features: [] });
    const other = await makeTeacher({ features: [] });
    actAs(teacher.user, { workspace: other.orgId });
    expect((await getTeacherContext()).orgId).toBe(teacher.orgId);
  });

  it('beta rollout by user', async () => {
    const a = await makeTeacher({ features: ['assistant'] });
    const b = await makeTeacher({ features: ['assistant'] });
    await setBeta('assistant', { userIds: [a.userId] });
    expect(await isFeatureEnabledFor({ teacherId: a.userId, orgId: a.orgId }, 'assistant')).toBe(true);
    expect(await isFeatureEnabledFor({ teacherId: b.userId, orgId: b.orgId }, 'assistant')).toBe(false);
  });

  it('students inherit the student side of their teacher’s effective features', async () => {
    const teacher = await makeTeacher({
      features: ['scheduling', 'planner', 'syllabus', 'quizzes', 'content_library', 'student_portal'],
    });
    await platformOn();
    const s = await makeStudent({ orgId: teacher.orgId, teacherId: teacher.userId });
    const side = await studentFeaturesFor({ teacherId: teacher.userId, orgId: teacher.orgId });
    expect(side.features.has('planner')).toBe(false); // teacher-only
    expect(side.features.has('quizzes')).toBe(true);
    expect(side.portal).toBe(true);

    actAs(s.user);
    const ctx = await getStudentContext();
    expect(ctx.studentIds).toEqual([s.studentId]);
    expect(ctx.teachers).toEqual([{ teacherId: teacher.userId, orgId: teacher.orgId }]);
    expect(ctx.features.has('quizzes')).toBe(true);
    await expect(
      requireStudentFeature(ctx, 'quizzes', { teacherId: teacher.userId, orgId: teacher.orgId }),
    ).resolves.toBeUndefined();

    // Teacher drops quizzes → students lose it immediately.
    await setTeacherFeatures(teacher.userId, ['scheduling', 'content_library', 'student_portal']);
    await expect(
      requireStudentFeature(ctx, 'quizzes', { teacherId: teacher.userId, orgId: teacher.orgId }),
    ).rejects.toMatchObject({ code: 'FEATURE_DISABLED' });

    // A teacher who doesn't teach this student is rejected as not found.
    const stranger = await makeTeacher({ features: ['quizzes'] });
    await expect(
      requireStudentFeature(ctx, 'quizzes', { teacherId: stranger.userId, orgId: stranger.orgId }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('validates a selection against availability', async () => {
    const teacher = await makeTeacher();
    await platformOn(FEATURE_KEYS_WITHOUT_SYLLABUS);
    const v = await validateTeacherSelection({ userId: teacher.userId, orgId: teacher.orgId }, ['planner']);
    expect(v).toMatchObject({
      ok: false,
      rejected: ['syllabus', 'planner'],
      added: ['scheduling', 'syllabus'],
    });
  });

  it('turning the platform switch off applies on the next request', async () => {
    const teacher = await makeTeacher({ features: ['messaging'] });
    await platformOn(['messaging']);
    expect(await isFeatureEnabledFor({ teacherId: teacher.userId, orgId: teacher.orgId }, 'messaging')).toBe(
      true,
    );
    await getDb()
      .update(platformFeatures)
      .set({ status: 'off' })
      .where(eq(platformFeatures.key, 'messaging'));
    expect(await isFeatureEnabledFor({ teacherId: teacher.userId, orgId: teacher.orgId }, 'messaging')).toBe(
      false,
    );
  });

  it('rejects non-teachers and anonymous callers', async () => {
    actAs(null);
    await expect(getTeacherContext()).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
    const teacher = await makeTeacher();
    const s = await makeStudent({ orgId: teacher.orgId, teacherId: teacher.userId });
    actAs(s.user);
    await expect(getTeacherContext()).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});

const FEATURE_KEYS_WITHOUT_SYLLABUS = (
  [
    'scheduling',
    'planner',
    'recording',
    'attendance',
    'summaries',
    'class_qa',
    'content_library',
    'ai_content',
    'quizzes',
    'difficulty',
    'assignments',
    'messaging',
    'notifications',
    'dashboard',
    'student_insights',
    'assistant',
    'student_portal',
  ] as const
).slice();
