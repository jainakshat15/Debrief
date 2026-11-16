import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { contentItems, contentShares, planItems, plans } from '@/db/schema';
import { getTeacherContext } from '@/lib/context';
import { getDb } from '@/lib/db';
import { createTestDb, type TestDb } from '@/lib/db/test-db';
import { addDays, toDateKey } from '@/lib/dates';
import type { FeatureKey } from '@/lib/features/keys';
import { createFileRecord } from '@/lib/storage';
import { actAs, makeStudent, makeTeacher, platformOn } from '@/lib/testing';
import { setTeacherFeatures } from '@/lib/tenancy';
import { createPlanMaterialAction, savePlanAction, schedulePlanAction } from '../actions';
import { meetingLinkProblem } from '../lib/platform';
import type { PlanRow } from '../types';
import { getPlan } from './service';

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
});
afterAll(async () => {
  await t.close();
});
beforeEach(async () => {
  actAs(null);
  await platformOn();
});

const FEATURES: FeatureKey[] = ['scheduling', 'syllabus', 'planner', 'content_library'];
const day = (n: number) => toDateKey(addDays(new Date(), n), 'Asia/Kolkata');

async function setup(features: FeatureKey[] = FEATURES) {
  const teacher = await makeTeacher({ features });
  const student = await makeStudent({ orgId: teacher.orgId, teacherId: teacher.userId });
  actAs(teacher.user);
  return { teacher, student };
}

const row = (batchId: string, extra: Partial<PlanRow> = {}): PlanRow => ({
  key: `k${Math.random().toString(36).slice(2)}`,
  title: 'BFS',
  subjectId: null,
  chapterId: null,
  topicId: null,
  date: day(5),
  time: '18:00',
  durationMin: 60,
  batchIds: [batchId],
  studentIds: [],
  note: null,
  classId: null,
  ...extra,
});

async function libraryItem(orgId: string, ownerId: string, title = 'BFS pre-read') {
  const [item] = await getDb()
    .insert(contentItems)
    .values({ orgId, ownerId, type: 'notes', status: 'draft', title, body: { type: 'notes', sections: [] } })
    .returning();
  return item!.id;
}

describe('video platform picker', () => {
  it('checks the link against the chosen platform', () => {
    expect(meetingLinkProblem('zoom', '')).toBeNull();
    expect(meetingLinkProblem('zoom', 'https://zoom.us/j/1234567890')).toBeNull();
    expect(meetingLinkProblem('zoom', 'https://meet.google.com/abc-defg-hij')).toMatch(
      /isn’t a Zoom meeting link/,
    );
    expect(meetingLinkProblem('google_meet', 'https://meet.google.com/abc-defg-hij')).toBeNull();
    expect(meetingLinkProblem('teams', 'https://teams.microsoft.com/l/meetup-join/19%3a')).toBeNull();
    expect(meetingLinkProblem('other', 'https://example.com/room')).toBeNull();
    expect(meetingLinkProblem('other', 'http://example.com/room')).toMatch(/https/);
  });

  it('saves the platform with the plan and rejects a link from another platform', async () => {
    const w = await setup();
    expect(
      await savePlanAction({
        name: 'Plan',
        meetingPlatform: 'zoom',
        meetingUrl: 'https://meet.google.com/abc-defg-hij',
        rows: [],
      }),
    ).toMatchObject({
      ok: false,
      error: { code: 'VALIDATION', fieldErrors: { meetingUrl: [expect.stringMatching(/Zoom/)] } },
    });
    const r = await savePlanAction({
      name: 'Plan',
      meetingPlatform: 'zoom',
      meetingUrl: 'https://zoom.us/j/1234567890',
      rows: [row(w.student.batchId)],
    });
    if (!r.ok) throw new Error(r.error.message);
    expect(r.data).toMatchObject({ meetingPlatform: 'zoom', meetingUrl: 'https://zoom.us/j/1234567890' });
    const s = await schedulePlanAction({ planId: r.data.id });
    if (!s.ok) throw new Error(s.error.message);
    expect(s.data.scheduled).toBe(1);
  });
});

describe('pre-class material per row', () => {
  it('attaches a library item and shares it as the class’s content when scheduled', async () => {
    const w = await setup();
    const itemId = await libraryItem(w.teacher.orgId, w.teacher.userId);
    const saved = await savePlanAction({
      name: 'Graphs',
      rows: [row(w.student.batchId, { materialItemId: itemId }), row(w.student.batchId, { date: day(6) })],
    });
    if (!saved.ok) throw new Error(saved.error.message);
    expect(saved.data.rows[0]?.materialItemId).toBe(itemId);
    expect(saved.data.materials[itemId]?.title).toBe('BFS pre-read');
    const s = await schedulePlanAction({ planId: saved.data.id });
    if (!s.ok) throw new Error(s.error.message);
    expect(s.data).toMatchObject({ scheduled: 2, materialsShared: 1 });
    const classId = s.data.plan.rows[0]?.classId;
    const shares = await getDb().select().from(contentShares).where(eq(contentShares.contentItemId, itemId));
    expect(shares).toMatchObject([{ batchId: w.student.batchId, classId }]);
    const [item] = await getDb().select().from(contentItems).where(eq(contentItems.id, itemId));
    expect(item).toMatchObject({ status: 'ready', classId });
  });

  it('turns an upload into a draft library item', async () => {
    const w = await setup();
    const { file } = await createFileRecord({
      orgId: w.teacher.orgId,
      ownerId: w.teacher.userId,
      filename: 'graphs.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 1000,
      purpose: 'content',
      feature: 'content_library',
    });
    const r = await createPlanMaterialAction({ fileId: file.id, title: 'graphs' });
    if (!r.ok) throw new Error(r.error.message);
    const [item] = await getDb().select().from(contentItems).where(eq(contentItems.id, r.data.id));
    expect(item).toMatchObject({ type: 'file', status: 'draft', fileId: file.id, ownerId: w.teacher.userId });
  });

  it('rejects another teacher’s item, and is blocked when the library or the planner is off', async () => {
    const a = await setup();
    const b = await setup();
    const theirs = await libraryItem(a.teacher.orgId, a.teacher.userId);
    expect(
      await savePlanAction({ name: 'X', rows: [row(b.student.batchId, { materialItemId: theirs })] }),
    ).toMatchObject({
      ok: false,
      error: { code: 'VALIDATION' },
    });
    await setTeacherFeatures(b.teacher.userId, ['scheduling', 'syllabus', 'planner']);
    expect(await createPlanMaterialAction({ fileId: 'fil_x', title: 'x' })).toMatchObject({
      ok: false,
      error: { code: 'FEATURE_DISABLED', feature: 'content_library' },
    });
    await setTeacherFeatures(b.teacher.userId, ['scheduling', 'syllabus', 'content_library']);
    expect(await createPlanMaterialAction({ fileId: 'fil_x', title: 'x' })).toMatchObject({
      ok: false,
      error: { code: 'FEATURE_DISABLED', feature: 'planner' },
    });
  });

  it('keeps the link but shares nothing while the library is off', async () => {
    const w = await setup();
    const itemId = await libraryItem(w.teacher.orgId, w.teacher.userId);
    const saved = await savePlanAction({
      name: 'Graphs',
      rows: [row(w.student.batchId, { materialItemId: itemId })],
    });
    if (!saved.ok) throw new Error(saved.error.message);
    await setTeacherFeatures(w.teacher.userId, ['scheduling', 'syllabus', 'planner']);
    const plan = await getPlan(await getTeacherContext(), saved.data.id);
    expect(plan.materials).toEqual({});
    // Saving without the library (the editor sends no material) keeps the stored link.
    const again = await savePlanAction({
      planId: saved.data.id,
      name: 'Graphs',
      rows: plan.rows.map((r) => ({ ...r, materialItemId: null })),
    });
    expect(again.ok).toBe(true);
    const [item] = await getDb().select().from(planItems).where(eq(planItems.planId, saved.data.id));
    expect(item?.contentItemId).toBe(itemId);
    const s = await schedulePlanAction({ planId: saved.data.id });
    expect(s).toMatchObject({ ok: true, data: { scheduled: 1, materialsShared: 0 } });
    expect(
      await getDb().select().from(contentShares).where(eq(contentShares.contentItemId, itemId)),
    ).toHaveLength(0);
    // Plans stay private to their teacher.
    const other = await setup();
    actAs(other.teacher.user);
    expect(await savePlanAction({ planId: saved.data.id, name: 'Mine now', rows: [] })).toMatchObject({
      ok: false,
      error: { code: 'NOT_FOUND' },
    });
    expect((await getDb().select().from(plans).where(eq(plans.id, saved.data.id)))[0]?.name).toBe('Graphs');
  });
});
