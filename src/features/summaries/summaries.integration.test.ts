import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { classBatches, classInvites, classSummaries, classTopics, orgFeaturePolicies, recordings } from '@/db/schema';
import { getContributions } from '@/features/registry';
import { clearAiFixtures, getFakeAiRequests, registerAiFixture } from '@/lib/ai';
import { getStudentContext, getTeacherContext } from '@/lib/context';
import { getDb } from '@/lib/db';
import { createTestDb, type TestDb } from '@/lib/db/test-db';
import { setEnvForTests } from '@/lib/env';
import { advanceFakeBot, resetFakeRecall } from '@/lib/recall';
import { actAs, makeInstitute, makeStudent, platformOn } from '@/lib/testing';
import { addMember, createBatch, setTeacherFeatures } from '@/lib/tenancy';
import { reconcileScheduledBot } from '@/features/recording';
// eslint-disable-next-line no-restricted-imports -- the recording family's polling entry, used to drive the fake bot
import { syncBot } from '@/features/recording/server/lifecycle';
// eslint-disable-next-line no-restricted-imports -- test helpers of the recording family
import { ALL_RECORDING_FEATURES, WEBHOOK_SECRET, drainAll, makeClass, makeClassWorld } from '@/features/recording/testing';
import {
  addActionItemAction,
  deleteActionItemAction,
  publishSummaryAction,
  regenerateAction,
  restoreVersionAction,
  setActionItemDoneAction,
  submitReviewAction,
  updateTopicAction,
} from './actions';
import { getActionItems } from './server/action-items';
import { getStudentSummary, getTeacherSummary } from './server/service';

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
  setEnvForTests({ RECALL_WEBHOOK_SECRET: WEBHOOK_SECRET, RECALL_PROVIDER: 'fake' });
});
afterAll(async () => {
  setEnvForTests(null);
  await t.close();
});

const SUMMARY = {
  tldr: 'We covered BFS and DFS.',
  topics: [
    { title: 'BFS', startSec: 0, endSec: 60, summary: 'BFS uses a queue.', points: ['Mark visited on enqueue'], examples: [], signal: 'mixed', teacherNote: 'Recap the visited set.', concepts: [{ term: 'Queue', definition: 'FIFO' }] },
    { title: 'DFS', startSec: 60, endSec: 130, summary: 'DFS goes deep first.', points: ['Topological sort'], examples: [], signal: 'good', teacherNote: '', concepts: [] },
  ],
  keyMoments: [{ atSec: 31, title: 'Aarav asked', text: 'Why mark visited on enqueue?' }],
  followUps: ['Read about Dijkstra.'],
  actionItems: { teacher: ['Recap BFS'], students: ['Implement BFS'] },
};

beforeEach(async () => {
  resetFakeRecall();
  clearAiFixtures();
  registerAiFixture('summaries.detect_topics', { object: { topics: [{ title: 'BFS', startSec: 0, endSec: 60 }, { title: 'DFS', startSec: 60, endSec: 130 }] } });
  registerAiFixture('summaries.class_summary', { object: SUMMARY });
  registerAiFixture('summaries.tldr', { object: { tldr: 'A shorter TL;DR.' } });
  await platformOn();
  actAs(null);
});

/** A class recorded by the fake bot, processed and waiting for review. */
async function processedClass(features = ALL_RECORDING_FEATURES) {
  const world = await makeClassWorld({ features });
  await reconcileScheduledBot(world.cls.id);
  const [rec] = await getDb().select().from(recordings).where(eq(recordings.classId, world.cls.id));
  advanceFakeBot(rec?.recallBotId as string, 'done');
  await syncBot(rec?.id as string);
  await drainAll();
  return world;
}

describe('quick review → summary', () => {
  it('writes the summary with the long-context model, links topics, keeps versions and publishes to students', async () => {
    const { cls, teacher, aarav } = await processedClass();
    actAs(teacher.user, { workspace: teacher.orgId });
    const before = await getTeacherSummary(await getTeacherContext(), cls.id);
    expect(before.cls.status).toBe('needs_review');
    expect(before.topics.map((x) => x.title)).toEqual(['BFS', 'DFS']);
    expect(before.capture?.lines).toBe(10);

    const res = await submitReviewAction({
      classId: cls.id,
      mode: 'check',
      topics: [
        { id: before.topics[0]?.id, title: 'BFS and the visited set', startSec: 0, endSec: 60 },
        { title: 'DFS', startSec: null, endSec: null },
      ],
      notes: 'Focus on the visited-set bug.',
      sections: { summary: true, recording: true, todos: true, content: false, qa: true },
      contentTypes: [],
      difficulty: 'mixed',
    });
    expect(res.ok).toBe(true);
    await drainAll();

    const req = getFakeAiRequests().find((r) => JSON.stringify(r).includes('Focus on the visited-set bug.'));
    expect(req).toBeDefined();
    const data = await getTeacherSummary(await getTeacherContext(), cls.id);
    expect(data.summary).toMatchObject({ status: 'ready', tldr: SUMMARY.tldr, version: 1 });
    expect(data.cls.status).toBe('ready');
    expect(data.topics.map((x) => x.title)).toEqual(['BFS and the visited set', 'DFS']);
    expect(data.topics[0]).toMatchObject({ summary: 'BFS uses a queue.', signal: 'mixed' });
    expect(data.topics[1]?.startSec).toBeGreaterThan(0);
    expect(data.moments).toHaveLength(1);
    expect(data.actionItems.map((a) => a.audience).sort()).toEqual(['student', 'teacher']);

    // Not published yet → the student sees nothing.
    actAs(aarav.user);
    expect((await getStudentSummary(await getStudentContext(), cls.id)).status).toBe('not_shared');

    actAs(teacher.user, { workspace: teacher.orgId });
    const edit = await updateTopicAction({ classId: cls.id, topicId: data.topics[1]?.id as string, summary: 'DFS explores deep first; reverse finishing order is a topological order.' });
    expect(edit.ok).toBe(true);
    const regen = await regenerateAction({ classId: cls.id, section: 'tldr' });
    expect(regen.ok).toBe(true);
    await drainAll();
    const after = await getTeacherSummary(await getTeacherContext(), cls.id);
    expect(after.summary?.tldr).toBe('A shorter TL;DR.');
    expect(after.versions.length).toBeGreaterThanOrEqual(2);
    expect(after.summary?.version).toBeGreaterThan(1);

    const restore = await restoreVersionAction({ classId: cls.id, versionId: after.versions[after.versions.length - 1]?.id as string });
    expect(restore.ok).toBe(true);
    const restored = await getTeacherSummary(await getTeacherContext(), cls.id);
    expect(restored.summary?.tldr).toBe(SUMMARY.tldr);

    const pub = await publishSummaryAction({ classId: cls.id, batchIds: [] });
    expect(pub.ok).toBe(true);
    actAs(aarav.user);
    const seen = await getStudentSummary(await getStudentContext(), cls.id);
    expect(seen.status).toBe('ready');
    expect(seen.topics[0]).toMatchObject({ signal: null, teacherNote: null }); // teacher-only fields hidden
    expect(seen.recording?.segments.length).toBe(10);
    expect(seen.canAsk).toBe(true);
  });

  it('validates the review form', async () => {
    const { cls, teacher } = await processedClass();
    actAs(teacher.user, { workspace: teacher.orgId });
    const noTopics = await submitReviewAction({ classId: cls.id, mode: 'manual', topics: [], notes: '', sections: { summary: true, recording: true, todos: true, content: true, qa: true }, contentTypes: [], difficulty: 'mixed' });
    expect(noTopics.ok).toBe(false);
    if (!noTopics.ok) expect(noTopics.error.fieldErrors?.topics?.[0]).toMatch(/at least one topic/);
    const noSections = await submitReviewAction({ classId: cls.id, mode: 'auto', topics: [], notes: '', sections: { summary: false, recording: false, todos: false, content: false, qa: false }, contentTypes: [], difficulty: 'mixed' });
    expect(noSections.ok).toBe(false);
  });

  it('only shows a published summary to students of the audience batches', async () => {
    const { cls, teacher } = await processedClass();
    // A second batch on the class with its own student.
    const other = await makeStudent({ orgId: teacher.orgId, teacherId: teacher.userId, name: 'Rohan Gupta' });
    await getDb().insert(classBatches).values({ classId: cls.id, batchId: other.batchId, orgId: teacher.orgId });
    actAs(teacher.user, { workspace: teacher.orgId });
    await submitReviewAction({ classId: cls.id, mode: 'auto', topics: [], notes: '', sections: { summary: true, recording: true, todos: true, content: false, qa: true }, contentTypes: [], difficulty: 'mixed' });
    await drainAll();
    const data = await getTeacherSummary(await getTeacherContext(), cls.id);
    const first = data.cls.batchIds.find((b) => b !== other.batchId) as string;
    expect((await publishSummaryAction({ classId: cls.id, batchIds: [first] })).ok).toBe(true);
    actAs(other.user);
    expect((await getStudentSummary(await getStudentContext(), cls.id)).status).toBe('not_shared');
  });
});

describe('gating and tenancy', () => {
  it('hides the Summary tab and blocks actions when summaries is off (teacher level)', async () => {
    const { cls, teacher } = await processedClass(['scheduling', 'recording', 'student_portal']);
    actAs(teacher.user, { workspace: teacher.orgId });
    const ctx = await getTeacherContext();
    expect(getContributions(ctx.features, 'classTabs', { audience: 'teacher' }).map((x) => x.id)).not.toContain('summaries.summary');
    const res = await submitReviewAction({ classId: cls.id, mode: 'auto', topics: [], notes: '', sections: { summary: true, recording: true, todos: true, content: true, qa: true }, contentTypes: [], difficulty: 'mixed' });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe('FEATURE_DISABLED');
    // detect-topics was skipped for this teacher
    expect(await getDb().select().from(classTopics).where(eq(classTopics.classId, cls.id))).toHaveLength(0);
  });

  it('does not stay "being written" when summaries are turned off before the job runs', async () => {
    const { cls, teacher } = await processedClass();
    actAs(teacher.user, { workspace: teacher.orgId });
    const res = await submitReviewAction({
      classId: cls.id,
      mode: 'auto',
      topics: [],
      notes: '',
      sections: { summary: true, recording: true, todos: true, content: false, qa: true },
      contentTypes: [],
      difficulty: 'mixed',
    });
    expect(res.ok).toBe(true);
    await setTeacherFeatures(teacher.user.id, ALL_RECORDING_FEATURES.filter((k) => k !== 'summaries'));
    await drainAll();
    const [row] = await getDb().select().from(classSummaries).where(eq(classSummaries.classId, cls.id));
    expect(row).toMatchObject({ status: 'failed', generatingSection: null });
  });

  it('is blocked when the platform switch is off', async () => {
    const { cls, teacher } = await processedClass();
    await platformOn(['summaries'], 'off');
    actAs(teacher.user, { workspace: teacher.orgId });
    const res = await regenerateAction({ classId: cls.id, section: 'all' });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe('FEATURE_DISABLED');
    await platformOn(['summaries'], 'on');
  });

  it('is blocked inside an institute that does not allow it', async () => {
    const { teacher } = await makeClassWorld();
    const inst = await makeInstitute(teacher.userId);
    await addMember(inst.orgId, teacher.userId, 'teacher');
    await getDb().insert(orgFeaturePolicies).values({ orgId: inst.orgId, featureKey: 'summaries', allowed: false });
    const { batchId } = await createBatch({ orgId: inst.orgId, name: 'Inst batch', teacherId: teacher.userId });
    const cls = await makeClass({ userId: teacher.userId, orgId: inst.orgId }, batchId);
    actAs(teacher.user, { workspace: inst.orgId });
    const ctx = await getTeacherContext();
    expect(ctx.features.has('summaries')).toBe(false);
    const res = await regenerateAction({ classId: cls.id, section: 'all' });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe('FEATURE_DISABLED');
  });

  it('other workspaces cannot read the summary', async () => {
    const { cls } = await processedClass();
    const { teacher: other } = await makeClassWorld();
    actAs(other.user, { workspace: other.orgId });
    await expect(getTeacherSummary(await getTeacherContext(), cls.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    // a student of another workspace
    const stranger = await makeStudent({ orgId: other.orgId, teacherId: other.userId });
    actAs(stranger.user);
    await expect(getStudentSummary(await getStudentContext(), cls.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('students lose the summary when the teacher turns summaries off', async () => {
    const { cls, teacher, aarav } = await processedClass();
    actAs(teacher.user, { workspace: teacher.orgId });
    await submitReviewAction({ classId: cls.id, mode: 'auto', topics: [], notes: '', sections: { summary: true, recording: true, todos: true, content: false, qa: true }, contentTypes: [], difficulty: 'mixed' });
    await drainAll();
    await publishSummaryAction({ classId: cls.id, batchIds: [] });
    await setTeacherFeatures(teacher.userId, ['scheduling', 'recording', 'student_portal']);
    actAs(aarav.user);
    await expect(getStudentSummary(await getStudentContext(), cls.id)).rejects.toMatchObject({ code: 'FEATURE_DISABLED' });
    const [s] = await getDb().select().from(classSummaries).where(eq(classSummaries.classId, cls.id));
    expect(s?.publishedAt).not.toBeNull(); // data is kept
  });
});

describe('regenerating a published summary (review #10)', () => {
  it('students keep the published version while it regenerates and after a failed run; a second run is refused', async () => {
    const { cls, teacher, aarav } = await processedClass();
    actAs(teacher.user, { workspace: teacher.orgId });
    const review = await submitReviewAction({
      classId: cls.id,
      mode: 'auto',
      topics: [],
      notes: '',
      sections: { summary: true, recording: true, todos: true, content: false, qa: true },
      contentTypes: [],
      difficulty: 'mixed',
    });
    expect(review.ok).toBe(true);
    await drainAll();
    actAs(teacher.user, { workspace: teacher.orgId });
    expect((await publishSummaryAction({ classId: cls.id, batchIds: [] })).ok).toBe(true);

    // A regeneration is queued (not yet run): students still see the published summary.
    registerAiFixture('summaries.tldr', () => {
      throw new Error('model down');
    });
    actAs(teacher.user, { workspace: teacher.orgId });
    expect((await regenerateAction({ classId: cls.id, section: 'tldr' })).ok).toBe(true);
    actAs(teacher.user, { workspace: teacher.orgId });
    expect(await regenerateAction({ classId: cls.id, section: 'tldr' })).toMatchObject({ ok: false, error: { code: 'CONFLICT' } });
    actAs(aarav.user);
    expect(await getStudentSummary(await getStudentContext(), cls.id)).toMatchObject({ status: 'ready', tldr: SUMMARY.tldr });

    // The run fails: the summary goes back to ready (error noted) and stays visible.
    await drainAll();
    const [row] = await getDb().select().from(classSummaries).where(eq(classSummaries.classId, cls.id));
    expect(row).toMatchObject({ status: 'ready', tldr: SUMMARY.tldr });
    expect(row?.error).toBeTruthy();
    actAs(aarav.user);
    expect((await getStudentSummary(await getStudentContext(), cls.id)).status).toBe('ready');
  });
});

describe('action items tab', () => {
  it('lists AI items, adds, ticks and deletes the teacher’s own', async () => {
    const { cls, teacher, aarav } = await processedClass();
    actAs(teacher.user, { workspace: teacher.orgId });
    await submitReviewAction({
      classId: cls.id,
      mode: 'auto',
      topics: [],
      notes: '',
      sections: { summary: true, recording: true, todos: true, content: false, qa: true },
      contentTypes: [],
      difficulty: 'mixed',
    });
    await drainAll();
    const ctx = await getTeacherContext();
    expect(getContributions(ctx.features, 'classTabs', { audience: 'teacher' }).map((x) => x.id)).toContain(
      'summaries.action-items',
    );
    const before = await getActionItems(ctx, cls.id);
    expect(before.mine.map((x) => x.text)).toContain('Recap BFS');
    expect(before.students.map((x) => x.text)).toContain('Implement BFS');
    expect(before.sharing).toBe('not_shared');
    // Scheduling invites the batch's students; the roster of the tab is the class's invites.
    await getDb()
      .insert(classInvites)
      .values({ orgId: teacher.orgId, classId: cls.id, studentId: aarav.studentId });

    const added = await addActionItemAction({
      classId: cls.id,
      audience: 'student',
      text: 'Revise DFS',
      studentId: aarav.studentId,
      dueDate: '2026-12-01',
    });
    expect(added.ok).toBe(true);
    const id = added.ok ? (added.data.id as string) : '';
    expect((await setActionItemDoneAction({ id, done: true })).ok).toBe(true);
    const after = await getActionItems(ctx, cls.id);
    const item = after.students.find((x) => x.id === id);
    expect(item).toMatchObject({
      text: 'Revise DFS',
      done: true,
      source: 'teacher',
      studentId: aarav.studentId,
    });
    expect(item?.dueAt).not.toBeNull();
    expect((await deleteActionItemAction({ id })).ok).toBe(true);
    expect((await getActionItems(ctx, cls.id)).students.find((x) => x.id === id)).toBeUndefined();
  });

  it('rejects a student who is not in the class and blocks other workspaces and a switched-off feature', async () => {
    const { cls, teacher } = await processedClass();
    const { teacher: other } = await makeClassWorld();
    const stranger = await makeStudent({ orgId: other.orgId, teacherId: other.userId });
    actAs(teacher.user, { workspace: teacher.orgId });
    const bad = await addActionItemAction({
      classId: cls.id,
      audience: 'student',
      text: 'x',
      studentId: stranger.studentId,
    });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.error.code).toBe('VALIDATION');
    const mine = await addActionItemAction({ classId: cls.id, audience: 'teacher', text: 'Call parents' });
    const id = mine.ok ? (mine.data.id as string) : '';

    actAs(other.user, { workspace: other.orgId });
    const res = await setActionItemDoneAction({ id, done: true });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe('NOT_FOUND');
    expect((await addActionItemAction({ classId: cls.id, audience: 'teacher', text: 'x' })).ok).toBe(false);

    await setTeacherFeatures(teacher.userId, ['scheduling', 'recording', 'student_portal']);
    actAs(teacher.user, { workspace: teacher.orgId });
    const off = await deleteActionItemAction({ id });
    expect(off.ok).toBe(false);
    if (!off.ok) expect(off.error.code).toBe('FEATURE_DISABLED');
  });

  it("shows a student only to-dos for everyone and their own, never another student's", async () => {
    const { cls, teacher, aarav, sneha } = await processedClass();
    actAs(teacher.user, { workspace: teacher.orgId });
    await submitReviewAction({
      classId: cls.id,
      mode: 'auto',
      topics: [],
      notes: '',
      sections: { summary: true, recording: true, todos: true, content: false, qa: true },
      contentTypes: [],
      difficulty: 'mixed',
    });
    await drainAll();
    actAs(teacher.user, { workspace: teacher.orgId });
    await getDb()
      .insert(classInvites)
      .values([
        { orgId: teacher.orgId, classId: cls.id, studentId: aarav.studentId },
        { orgId: teacher.orgId, classId: cls.id, studentId: sneha.studentId },
      ]);
    expect((await addActionItemAction({ classId: cls.id, audience: 'student', text: 'Only for Sneha', studentId: sneha.studentId })).ok).toBe(true);
    expect((await addActionItemAction({ classId: cls.id, audience: 'student', text: 'Only for Aarav', studentId: aarav.studentId })).ok).toBe(true);
    expect((await publishSummaryAction({ classId: cls.id, batchIds: [] })).ok).toBe(true);

    actAs(aarav.user);
    const todos = (await getStudentSummary(await getStudentContext(), cls.id)).todos.map((t) => t.text);
    expect(todos).toContain('Only for Aarav');
    expect(todos).not.toContain('Only for Sneha');
  });
});
