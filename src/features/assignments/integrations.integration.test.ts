import { and, eq, isNull } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { assignments, chapters, contentItems, contentShares, subjects, topics } from '@/db/schema';
import { getStudentContext, getTeacherContext } from '@/lib/context';
import { getDb } from '@/lib/db';
import { createTestDb, type TestDb } from '@/lib/db/test-db';
import type { FeatureKey } from '@/lib/features/keys';
import { actAs, makeStudent, makeTeacher, platformOn } from '@/lib/testing';
import { setTeacherFeatures } from '@/lib/tenancy';
import { saveAssignmentAction } from './actions';
import { formOptions } from './components/form-data';
import type { AssignmentFieldsInput } from './schemas';
import { studentMaterial } from './server/material';

/** Optional integrations of the assignment form: syllabus links, study material (content library), difficulty. */

const BASE: FeatureKey[] = ['assignments', 'notifications', 'student_portal'];
const ALL: FeatureKey[] = [...BASE, 'syllabus', 'content_library', 'difficulty'];
const HOUR = 3_600_000;

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
  await platformOn(ALL);
});
afterAll(async () => {
  await t.close();
});
beforeEach(() => actAs(null));

async function world(features: FeatureKey[] = ALL) {
  const teacher = await makeTeacher({ features, name: 'Priya Sharma' });
  const s1 = await makeStudent({ orgId: teacher.orgId, teacherId: teacher.userId, name: 'Sneha Iyer' });
  const db = getDb();
  const [subject] = await db
    .insert(subjects)
    .values({ orgId: teacher.orgId, ownerId: teacher.userId, name: 'Algorithms' })
    .returning();
  const [chapter] = await db.insert(chapters).values({ orgId: teacher.orgId, subjectId: subject!.id, name: 'Graphs' }).returning();
  const [other] = await db.insert(chapters).values({ orgId: teacher.orgId, subjectId: subject!.id, name: 'Sorting' }).returning();
  const [topic] = await db
    .insert(topics)
    .values({ orgId: teacher.orgId, subjectId: subject!.id, chapterId: chapter!.id, name: 'Dijkstra' })
    .returning();
  const [sortTopic] = await db
    .insert(topics)
    .values({ orgId: teacher.orgId, subjectId: subject!.id, chapterId: other!.id, name: 'Heapsort' })
    .returning();
  const [notes] = await db
    .insert(contentItems)
    .values({ orgId: teacher.orgId, ownerId: teacher.userId, type: 'notes', status: 'ready', title: 'Shortest paths notes' })
    .returning();
  const [draft] = await db
    .insert(contentItems)
    .values({ orgId: teacher.orgId, ownerId: teacher.userId, type: 'flashcards', status: 'draft', title: 'Graph terms' })
    .returning();
  const [busy] = await db
    .insert(contentItems)
    .values({
      orgId: teacher.orgId,
      ownerId: teacher.userId,
      type: 'notes',
      status: 'draft',
      source: 'ai',
      title: 'Being written',
      generation: { history: [], state: 'running' },
    })
    .returning();
  return {
    teacher,
    s1,
    batchId: s1.batchId,
    subjectId: subject!.id,
    chapterId: chapter!.id,
    topicId: topic!.id,
    sortTopicId: sortTopic!.id,
    notesId: notes!.id,
    draftId: draft!.id,
    busyId: busy!.id,
  };
}

function fields(batchId: string, extra: Partial<AssignmentFieldsInput> = {}): AssignmentFieldsInput {
  return {
    title: 'Implement Dijkstra with a heap',
    batchIds: [batchId],
    dueAt: new Date(Date.now() + 48 * HOUR),
    marks: 20,
    remindBeforeHours: 24,
    ...extra,
  };
}

async function row(id: string) {
  const [a] = await getDb().select().from(assignments).where(eq(assignments.id, id));
  return a!;
}

async function sharesOf(itemId: string) {
  return getDb()
    .select()
    .from(contentShares)
    .where(and(eq(contentShares.contentItemId, itemId), isNull(contentShares.revokedAt)));
}

describe('assignment form integrations', () => {
  it('saves syllabus links, study material and difficulty when the features are on', async () => {
    const w = await world();
    actAs(w.teacher.user, { workspace: w.teacher.orgId });
    const options = await formOptions(await getTeacherContext());
    expect(options.syllabus?.subjects.map((s) => s.name)).toEqual(['Algorithms']);
    // Items still being written by the AI can't be attached.
    expect(options.material?.map((m) => m.id).sort()).toEqual([w.notesId, w.draftId].sort());
    expect(options.difficulty).toBe(true);
    expect(options.timeZoneNote).toMatch(/^Times are in /);

    const r = await saveAssignmentAction({
      share: false,
      fields: fields(w.batchId, {
        subjectId: w.subjectId,
        chapterId: w.chapterId,
        topicIds: [w.topicId],
        contentItemIds: [w.notesId],
        difficulty: 'hard',
      }),
    });
    expect(r).toMatchObject({ ok: true });
    if (!r.ok) return;
    expect(await row(r.data.id)).toMatchObject({
      subjectId: w.subjectId,
      chapterId: w.chapterId,
      topicIds: [w.topicId],
      contentItemIds: [w.notesId],
      difficulty: 'hard',
    });
    // A draft assignment doesn't share anything yet.
    expect(await sharesOf(w.notesId)).toHaveLength(0);
  });

  it('rejects topics outside the chapter, material that isn’t the teacher’s, and unfinished AI drafts', async () => {
    const w = await world();
    const stranger = await world();
    actAs(w.teacher.user, { workspace: w.teacher.orgId });
    expect(
      await saveAssignmentAction({
        share: false,
        fields: fields(w.batchId, { subjectId: w.subjectId, chapterId: w.chapterId, topicIds: [w.sortTopicId] }),
      }),
    ).toMatchObject({ ok: false, error: { code: 'VALIDATION', fieldErrors: { topicIds: expect.any(Array) } } });
    expect(
      await saveAssignmentAction({ share: false, fields: fields(w.batchId, { subjectId: stranger.subjectId }) }),
    ).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
    expect(
      await saveAssignmentAction({ share: false, fields: fields(w.batchId, { contentItemIds: [stranger.notesId] }) }),
    ).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
    expect(
      await saveAssignmentAction({ share: false, fields: fields(w.batchId, { contentItemIds: [w.busyId] }) }),
    ).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
  });

  it('shares the material with the assignment’s students when it is sent, and students see it on the assignment', async () => {
    const w = await world();
    actAs(w.teacher.user, { workspace: w.teacher.orgId });
    const r = await saveAssignmentAction({
      share: true,
      fields: fields(w.batchId, { contentItemIds: [w.notesId, w.draftId] }),
    });
    expect(r).toMatchObject({ ok: true, data: { shared: true } });
    if (!r.ok) return;
    expect((await sharesOf(w.notesId)).map((s) => s.batchId)).toEqual([w.batchId]);
    // Sharing publishes the draft.
    const [draft] = await getDb().select().from(contentItems).where(eq(contentItems.id, w.draftId));
    expect(draft?.status).toBe('ready');

    actAs(w.s1.user);
    const material = await studentMaterial(await getStudentContext(), [w.notesId, w.draftId]);
    expect(material).toEqual([
      expect.objectContaining({ id: w.notesId, href: `/learn/content/${w.notesId}`, typeLabel: 'Study notes' }),
      expect.objectContaining({ id: w.draftId, href: `/learn/content/${w.draftId}` }),
    ]);

    // Material added later to a shared assignment is shared too.
    const [more] = await getDb()
      .insert(contentItems)
      .values({ orgId: w.teacher.orgId, ownerId: w.teacher.userId, type: 'practice', status: 'ready', title: 'Practice set' })
      .returning();
    actAs(w.teacher.user, { workspace: w.teacher.orgId });
    expect(
      await saveAssignmentAction({
        id: r.data.id,
        share: false,
        fields: fields(w.batchId, { contentItemIds: [w.notesId, w.draftId, more!.id] }),
      }),
    ).toMatchObject({ ok: true });
    expect(await sharesOf(more!.id)).toHaveLength(1);
  });

  it('a student never sees material that wasn’t shared with them', async () => {
    const w = await world();
    const other = await world();
    actAs(w.s1.user);
    expect(await studentMaterial(await getStudentContext(), [w.notesId, other.notesId])).toEqual([]);
  });

  it('with the features off: no pickers, nothing changed, stored values kept; students lose the material', async () => {
    const w = await world();
    actAs(w.teacher.user, { workspace: w.teacher.orgId });
    const created = await saveAssignmentAction({
      share: true,
      fields: fields(w.batchId, {
        subjectId: w.subjectId,
        chapterId: w.chapterId,
        topicIds: [w.topicId],
        contentItemIds: [w.notesId],
        difficulty: 'easy',
      }),
    });
    if (!created.ok) throw new Error(JSON.stringify(created.error));

    await setTeacherFeatures(w.teacher.userId, BASE);
    actAs(w.teacher.user, { workspace: w.teacher.orgId });
    const options = await formOptions(await getTeacherContext());
    expect(options).toMatchObject({ syllabus: null, material: null, difficulty: false });

    // Saving without those fields (the form doesn't show them) keeps what is stored.
    expect(
      await saveAssignmentAction({ id: created.data.id, share: false, fields: fields(w.batchId, { title: 'Renamed' }) }),
    ).toMatchObject({ ok: true });
    expect(await row(created.data.id)).toMatchObject({
      title: 'Renamed',
      subjectId: w.subjectId,
      topicIds: [w.topicId],
      contentItemIds: [w.notesId],
      difficulty: 'easy',
    });

    actAs(w.s1.user);
    const ctx = await getStudentContext();
    expect(await studentMaterial(ctx, [w.notesId])).toEqual([]);

    await setTeacherFeatures(w.teacher.userId, ALL);
    expect(await studentMaterial(await getStudentContext(), [w.notesId])).toHaveLength(1);
  });
});
