import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { invites, jobs, teacherFeatures } from '@/db/schema';
import { getDb } from '@/lib/db';
import { createTestDb, type TestDb } from '@/lib/db/test-db';
import {
  getInstituteContext,
  getStudentContext,
  getTeacherContext,
  getViewer,
  setActiveWorkspace,
} from '@/lib/context';
import { resolveEffectiveFeatures, validateTeacherSelection } from '@/lib/features';
import { actAs, makeInstitute, makeStudent, makeTeacher, makeUser, platformOn } from '@/lib/testing';
import { addMember } from '@/lib/tenancy';
import { acceptInviteAction, inviteMembersAction, setPolicyAction } from '../actions/institute';
import {
  createBatchAction,
  emailInvitesAction,
  importCsvAction,
  removeStudentAction,
} from '../actions/batches';
import { saveAiContextAction, saveFeaturesAction, saveProfileAction, switchWorkspaceAction } from '../actions/account';
import { addStudentAction, addToBatchAction, inviteStudentAction, removeFromBatchAction } from '../actions/roster';
import { completeOnboarding, loadTeacherAccount, saveFeatureSelection } from './account';
import { loadAiContext } from './ai-context';
import { listBatches, listRoster, requireBatch } from './batches';
import { setInstitutePolicy } from './institutes';
import { acceptInvite, getOrCreateLinkInvite, lookupInvite, regenerateLinkInvite } from './invites';
import { formatJoinCode, inviteTokenFor, normaliseInviteInput } from './tokens';

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
  await platformOn();
});
afterAll(async () => {
  await t.close();
});
beforeEach(() => actAs(null));

describe('invite tokens', () => {
  it('derives a stable 12-character code and normalises what people type', () => {
    const token = inviteTokenFor('inv_01aaaaaaaaaaaaaaaaaaaaaaaa', 'secret-a');
    expect(token).toMatch(/^[0-9a-hjkmnp-tv-z]{12}$/);
    expect(inviteTokenFor('inv_01aaaaaaaaaaaaaaaaaaaaaaaa', 'secret-a')).toBe(token);
    expect(inviteTokenFor('inv_01aaaaaaaaaaaaaaaaaaaaaaaa', 'secret-b')).not.toBe(token);
    const code = formatJoinCode(token);
    expect(normaliseInviteInput(code)).toBe(token);
    expect(normaliseInviteInput(` ${code.toLowerCase()} `)).toBe(token);
    expect(normaliseInviteInput(`https://x.example/invite/${token}?a=1`)).toBe(token);
    expect(normaliseInviteInput('nope')).toBeNull();
  });
});

describe('sign-up → onboarding', () => {
  it('saving the profile makes a teacher; features persist with dependencies', async () => {
    const user = await makeUser({ name: 'Nisha Kapoor' });
    actAs(user);
    const profile = await saveProfileAction({
      name: 'Nisha Kapoor',
      title: 'Teacher',
      subjects: ['Physics'],
      exams: ['JEE'],
      institutionKind: 'Test prep',
      timeZone: 'Asia/Kolkata',
      onboarding: true,
    });
    expect(profile.ok).toBe(true);
    actAs(user);
    const saved = await saveFeaturesAction({ features: ['summaries', 'student_portal'], onboarding: true });
    expect(saved.ok).toBe(true);
    if (!saved.ok) return;
    expect(saved.data.selection.sort()).toEqual(
      ['recording', 'scheduling', 'student_portal', 'summaries'].sort(),
    );
    expect(saved.data.added.sort()).toEqual(['recording', 'scheduling']);
    expect(saved.data.price.totalPaise).toBeGreaterThan(saved.data.price.basePaise);
    const account = await loadTeacherAccount(user.id);
    expect(account).toMatchObject({
      isTeacher: true,
      onboarded: false,
      subjects: ['Physics'],
      exams: ['JEE'],
    });
    expect(account.draft.step).toBe(2);
    await completeOnboarding(user.id);
    expect((await loadTeacherAccount(user.id)).onboarded).toBe(true);
  });

  it('rejects features the platform has switched off', async () => {
    const teacher = await makeTeacher();
    await platformOn(['planner'], 'off');
    await expect(
      saveFeatureSelection({ userId: teacher.userId, orgId: teacher.orgId }, ['planner']),
    ).rejects.toMatchObject({
      code: 'VALIDATION',
    });
    await platformOn(['planner'], 'on');
  });

  it('features cannot be saved before the profile (no teaching workspace)', async () => {
    const user = await makeUser();
    actAs(user);
    const res = await saveFeaturesAction({ features: ['scheduling'] });
    expect(res).toMatchObject({ ok: false, error: { code: 'FORBIDDEN' } });
  });
});

describe('batches and invites', () => {
  it('creates a batch, invites by email and CSV, and blocks other tenants', async () => {
    const teacher = await makeTeacher({ features: ['scheduling'] });
    actAs(teacher.user, { workspace: teacher.orgId });
    const created = await createBatchAction({ name: 'Physics Batch A', kind: 'cohort' });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const batchId = created.data.batchId;

    actAs(teacher.user, { workspace: teacher.orgId });
    const emailed = await emailInvitesAction({ batchId, emails: ['meera@example.com', 'rohan@example.com'] });
    expect(emailed).toMatchObject({
      ok: true,
      data: { invited: ['meera@example.com', 'rohan@example.com'] },
    });
    const queued = await getDb().select().from(jobs).where(eq(jobs.name, 'platform.send_email'));
    expect(queued.length).toBeGreaterThanOrEqual(2);

    actAs(teacher.user, { workspace: teacher.orgId });
    const csv = await importCsvAction({
      batchId,
      csv: 'name,email\nAarav Patel,aarav@example.com\nBad Row,not-an-email\nDupe,aarav@example.com',
      sendEmails: false,
    });
    expect(csv.ok).toBe(true);
    if (!csv.ok) return;
    expect(csv.data.added).toEqual(['aarav@example.com']);
    expect(csv.data.errors).toHaveLength(1);
    expect(csv.data.duplicates).toHaveLength(1);

    actAs(teacher.user, { workspace: teacher.orgId });
    const ctx = await getTeacherContext();
    const roster = await listRoster(ctx, batchId);
    expect(roster.map((r) => r.email).sort()).toEqual([
      'aarav@example.com',
      'meera@example.com',
      'rohan@example.com',
    ]);
    expect(roster.find((r) => r.email === 'meera@example.com')?.status).toBe('invited');

    // Removing keeps the roster entry but drops the enrollment.
    const aarav = roster.find((r) => r.email === 'aarav@example.com');
    actAs(teacher.user, { workspace: teacher.orgId });
    expect((await removeStudentAction({ batchId, studentId: aarav?.studentId ?? '' })).ok).toBe(true);
    actAs(teacher.user, { workspace: teacher.orgId });
    expect((await listRoster(await getTeacherContext(), batchId)).length).toBe(2);

    // Another teacher can't see or touch it.
    const other = await makeTeacher();
    actAs(other.user, { workspace: other.orgId });
    const otherCtx = await getTeacherContext();
    await expect(requireBatch(otherCtx, batchId)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(await listBatches(otherCtx)).toEqual([]);
    actAs(other.user, { workspace: other.orgId });
    expect(await emailInvitesAction({ batchId, emails: ['x@example.com'] })).toMatchObject({
      ok: false,
      error: { code: 'NOT_FOUND' },
    });
  });

  it('accepts a link invite once per person; handles expired, revoked, used, wrong email and teachers', async () => {
    const teacher = await makeTeacher({ features: ['scheduling', 'student_portal'] });
    actAs(teacher.user, { workspace: teacher.orgId });
    const ctx = await getTeacherContext();
    const created = await createBatchAction({ name: 'DSA Batch 9' });
    if (!created.ok) throw new Error('batch');
    const batchId = created.data.batchId;
    const link = await getOrCreateLinkInvite(ctx, batchId);
    expect((await getOrCreateLinkInvite(ctx, batchId)).token).toBe(link.token);

    const student = await makeUser({ name: 'Meera Joshi' });
    actAs(student);
    const accepted = await acceptInviteAction({ token: link.token });
    expect(accepted).toMatchObject({
      ok: true,
      data: { kind: 'batch', alreadyMember: false, redirectTo: '/learn' },
    });
    actAs(student);
    const sctx = await getStudentContext();
    expect(sctx.rosters[0]?.batchIds).toEqual([batchId]);
    expect(sctx.portal).toBe(true);
    // Accepting again is fine and reports "already in".
    actAs(student);
    expect(await acceptInviteAction({ token: link.token })).toMatchObject({
      ok: true,
      data: { alreadyMember: true },
    });

    // The teacher of the batch can't join as a student.
    actAs(teacher.user);
    expect(await acceptInviteAction({ token: link.token })).toMatchObject({
      ok: false,
      error: { code: 'FORBIDDEN' },
    });

    // Regenerating revokes the old link.
    const fresh = await regenerateLinkInvite(ctx, batchId, 7);
    expect((await lookupInvite(link.token)).status).toBe('revoked');
    expect((await lookupInvite(fresh.token)).status).toBe('valid');

    // Expired.
    await getDb()
      .update(invites)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(invites.id, fresh.inviteId));
    expect((await lookupInvite(fresh.token)).status).toBe('expired');
    actAs(await makeUser());
    expect(await acceptInviteAction({ token: fresh.token })).toMatchObject({
      ok: false,
      error: { code: 'CONFLICT' },
    });
    expect((await lookupInvite('zzzzzzzzzzzz')).status).toBe('not_found');

    // Email invite: one use, only for that email.
    actAs(teacher.user, { workspace: teacher.orgId });
    await emailInvitesAction({ batchId, emails: ['kabir@example.com'] });
    const [emailInvite] = await getDb().select().from(invites).where(eq(invites.email, 'kabir@example.com'));
    const token = inviteTokenFor(emailInvite?.id ?? '');
    const stranger = await makeUser();
    actAs(stranger);
    expect(await acceptInviteAction({ token })).toMatchObject({ ok: false, error: { code: 'FORBIDDEN' } });
    const kabir = await makeUser({ email: 'kabir@example.com', name: 'Kabir Singh' });
    actAs(kabir);
    expect((await acceptInviteAction({ token })).ok).toBe(true);
    expect((await lookupInvite(token)).status).toBe('used');
  });
});

describe('roster from the Students page', () => {
  it('adds a student into batches, moves students between batches, invites them, and blocks other teachers', async () => {
    const teacher = await makeTeacher({ features: ['scheduling'] });
    const as = () => actAs(teacher.user, { workspace: teacher.orgId });
    as();
    const a = await createBatchAction({ name: 'Batch A', kind: 'cohort' });
    as();
    const b = await createBatchAction({ name: 'Batch B', kind: 'group' });
    if (!a.ok || !b.ok) throw new Error('batches');
    const batchA = a.data.batchId;
    const batchB = b.data.batchId;

    as();
    const added = await addStudentAction({
      name: 'Diya Menon',
      email: 'Diya@Example.com',
      phone: '+91 98000 00000',
      batchIds: [batchA, batchB],
      sendInvite: true,
    });
    expect(added).toMatchObject({ ok: true, data: { invited: true, alreadyJoined: false } });
    if (!added.ok) return;
    const studentId = added.data.studentId;
    // One invite email, not one per batch.
    const open = await getDb().select().from(invites).where(eq(invites.email, 'diya@example.com'));
    expect(open.filter((i) => !i.revokedAt)).toHaveLength(1);
    as();
    expect((await listRoster(await getTeacherContext(), batchB)).map((r) => r.studentId)).toEqual([studentId]);

    as();
    expect(await removeFromBatchAction({ batchId: batchB, studentIds: [studentId] })).toMatchObject({
      ok: true,
      data: { removed: 1 },
    });
    as();
    expect(await addToBatchAction({ batchId: batchB, studentIds: [studentId] })).toMatchObject({
      ok: true,
      data: { added: 1 },
    });
    as();
    expect(await inviteStudentAction({ studentId })).toMatchObject({ ok: true, data: { email: 'diya@example.com' } });

    // Without a batch: on the roster only, no invite.
    as();
    const loose = await addStudentAction({ name: 'Kiran', email: 'kiran@example.com', batchIds: [], sendInvite: true });
    expect(loose).toMatchObject({ ok: true, data: { invited: false } });
    if (!loose.ok) return;
    as();
    expect(await inviteStudentAction({ studentId: loose.data.studentId })).toMatchObject({
      ok: false,
      error: { code: 'VALIDATION' },
    });

    // Another teacher (other workspace) can't touch the batch or the student.
    const other = await makeTeacher();
    actAs(other.user, { workspace: other.orgId });
    expect(await addToBatchAction({ batchId: batchA, studentIds: [studentId] })).toMatchObject({
      ok: false,
      error: { code: 'NOT_FOUND' },
    });
    const otherBatch = await (async () => {
      actAs(other.user, { workspace: other.orgId });
      const r = await createBatchAction({ name: 'Theirs', kind: 'cohort' });
      return r.ok ? r.data.batchId : '';
    })();
    actAs(other.user, { workspace: other.orgId });
    expect(await addToBatchAction({ batchId: otherBatch, studentIds: [studentId] })).toMatchObject({
      ok: false,
      error: { code: 'NOT_FOUND' },
    });
    actAs(other.user, { workspace: other.orgId });
    expect(await inviteStudentAction({ studentId })).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
  });
});

describe('institutes', () => {
  it('institute policy narrows what teachers there can pick (personal workspace unaffected)', async () => {
    const owner = await makeTeacher();
    const { orgId } = await makeInstitute(owner.userId, 'Lumen Coaching');
    const teacher = await makeTeacher({ features: ['scheduling', 'recording'] });
    await addMember(orgId, teacher.userId, 'teacher');

    actAs(owner.user);
    const blocked = await setPolicyAction({ orgId, feature: 'recording', allowed: false });
    expect(blocked.ok).toBe(true);

    const inInstitute = await resolveEffectiveFeatures({ userId: teacher.userId, orgId });
    expect(inInstitute.effective.has('recording')).toBe(false);
    expect(inInstitute.states.recording.reason).toBe('institute_blocked');
    expect(inInstitute.states.summaries.available).toBe(false);
    const personal = await resolveEffectiveFeatures({ userId: teacher.userId, orgId: teacher.orgId });
    expect(personal.effective.has('recording')).toBe(true);
    expect((await validateTeacherSelection({ userId: teacher.userId, orgId }, ['summaries'])).ok).toBe(false);

    // Saving while in the institute keeps the blocked selection for the personal workspace.
    await saveFeatureSelection({ userId: teacher.userId, orgId }, ['scheduling', 'syllabus']);
    const rows = await getDb()
      .select()
      .from(teacherFeatures)
      .where(eq(teacherFeatures.userId, teacher.userId));
    expect(rows.map((r) => r.featureKey).sort()).toEqual(['recording', 'scheduling', 'syllabus']);

    // A plain teacher can't change the policy; another tenant gets NOT_FOUND.
    actAs(teacher.user);
    expect(await setPolicyAction({ orgId, feature: 'recording', allowed: true })).toMatchObject({
      ok: false,
      error: { code: 'NOT_FOUND' },
    });

    // Allowing it again restores it.
    actAs(owner.user);
    const slug = (await getViewer()).memberships.find((m) => m.orgId === orgId)?.orgSlug ?? '';
    await setInstitutePolicy(await getInstituteContext(slug), 'recording', true);
    expect(
      (await resolveEffectiveFeatures({ userId: teacher.userId, orgId })).states.recording.reason,
    ).not.toBe('institute_blocked');
  });

  it('institute invites add teachers; switching workspace validates membership', async () => {
    const owner = await makeTeacher();
    const { orgId } = await makeInstitute(owner.userId, 'Northfield');
    actAs(owner.user);
    const sent = await inviteMembersAction({ orgId, emails: ['new.teacher@example.com'], role: 'teacher' });
    expect(sent).toMatchObject({ ok: true, data: { invited: ['new.teacher@example.com'] } });
    const [row] = await getDb().select().from(invites).where(eq(invites.email, 'new.teacher@example.com'));
    const token = inviteTokenFor(row?.id ?? '');

    const newcomer = await makeUser({ email: 'new.teacher@example.com', name: 'New Teacher' });
    actAs(newcomer);
    const viewer = await getViewer();
    const result = await acceptInvite(viewer, token);
    expect(result).toMatchObject({ kind: 'workspace', redirectTo: '/teach' });

    actAs(newcomer);
    expect((await switchWorkspaceAction(orgId)).ok).toBe(true);
    actAs(newcomer, { workspace: orgId });
    expect((await getTeacherContext()).orgId).toBe(orgId);

    const outsider = await makeTeacher();
    actAs(outsider.user);
    expect(await switchWorkspaceAction(orgId)).toMatchObject({ ok: false, error: { code: 'FORBIDDEN' } });
    await expect(setActiveWorkspace(orgId)).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('a student enrolled by a teacher sees no portal when it is off', async () => {
    const teacher = await makeTeacher({ features: ['scheduling'] });
    const s = await makeStudent({ orgId: teacher.orgId, teacherId: teacher.userId });
    actAs(s.user);
    const ctx = await getStudentContext();
    expect(ctx.portal).toBe(false);
    // The portal is per teacher: with it off, none of this teacher's student side shows in /learn.
    expect(ctx.features.has('scheduling')).toBe(false);
  });
});

describe('Settings → AI context', () => {
  it('saves the teacher layer; only owners and admins change the notes for all teachers', async () => {
    const owner = await makeTeacher();
    const { orgId } = await makeInstitute(owner.userId, 'Context Academy');
    await addMember(orgId, owner.userId, 'teacher');
    const teacher = await makeTeacher();
    await addMember(orgId, teacher.userId, 'teacher');

    actAs(owner.user, { workspace: orgId });
    const saved = await saveAiContextAction({
      context: 'JEE aspirants, Class 12',
      style: ['Exam-focused', 'Exam-focused', 'Problem-solving'],
      emphasis: ['Formulas and definitions'],
      tone: 'Concise',
      language: 'Hinglish',
      orgNotes: 'Use SI units everywhere.',
    });
    expect(saved.ok).toBe(true);
    const layers = await loadAiContext(await getTeacherContext());
    expect(layers.mine).toMatchObject({ context: 'JEE aspirants, Class 12', style: ['Exam-focused', 'Problem-solving'], tone: 'Concise', language: 'Hinglish' });
    expect(layers.orgNotes).toBe('Use SI units everywhere.');
    expect(layers.canEditOrgNotes).toBe(true);
    expect(layers.sharedWith).toBe(1);

    actAs(teacher.user, { workspace: orgId });
    const denied = await saveAiContextAction({ style: [], emphasis: [], tone: 'Neutral', language: 'English', orgNotes: 'Mine now' });
    expect(denied.ok).toBe(false);
    if (!denied.ok) expect(denied.error.code).toBe('FORBIDDEN');
    expect((await saveAiContextAction({ style: [], emphasis: [], tone: 'Neutral', language: 'English' })).ok).toBe(true);
    const teacherLayers = await loadAiContext(await getTeacherContext());
    expect(teacherLayers.orgNotes).toBe('Use SI units everywhere.');
    expect(teacherLayers.canEditOrgNotes).toBe(false);
  });

  it('rejects signed-out callers and students', async () => {
    expect((await saveAiContextAction({ style: [], emphasis: [], tone: 'Neutral', language: 'English' })).ok).toBe(false);
    const owner = await makeTeacher();
    const student = await makeStudent({ orgId: owner.orgId, teacherId: owner.userId });
    actAs(student.user);
    expect((await saveAiContextAction({ style: [], emphasis: [], tone: 'Neutral', language: 'English' })).ok).toBe(false);
  });
});
