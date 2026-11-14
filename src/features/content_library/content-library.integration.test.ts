import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getStudentContext, getTeacherContext } from '@/lib/context';
import { createTestDb, type TestDb } from '@/lib/db/test-db';
import type { FeatureKey } from '@/lib/features/keys';
import { actAs, makeStudent, makeTeacher, platformOn } from '@/lib/testing';
import { createBatch, enrollStudent, setTeacherFeatures } from '@/lib/tenancy';
import {
  createItemAction,
  deleteItemsAction,
  setProgressAction,
  shareAction,
  unshareAction,
  updateItemAction,
} from './actions';
import { resolveAudience } from './server/audience';
import { getItemDetail, listLibrary } from './server/items';
import { getStudentItem, listStudentContent, loadStudentItems } from './server/student';

const ALL: FeatureKey[] = ['content_library', 'quizzes', 'difficulty', 'student_portal'];

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
  await platformOn();
});
afterAll(async () => {
  await t.close();
});

const notes = {
  title: 'BFS notes',
  status: 'ready' as const,
  difficulty: 'easy' as const,
  body: { type: 'notes' as const, sections: [{ heading: 'Queue', body: 'BFS uses a **queue**.' }] },
};

async function world() {
  const teacher = await makeTeacher({ features: ALL });
  const a = await makeStudent({ orgId: teacher.orgId, teacherId: teacher.userId, name: 'Aarav Patel' });
  const b = await makeStudent({ orgId: teacher.orgId, teacherId: teacher.userId, batchId: a.batchId, name: 'Sneha Iyer' });
  const c = await makeStudent({ orgId: teacher.orgId, teacherId: teacher.userId, name: 'Rohan Gupta' });
  actAs(teacher.user);
  const created = await createItemAction(notes);
  if (!created.ok) throw new Error(created.error.message);
  return { teacher, a, b, c, itemId: created.data.id };
}

describe('content library', () => {
  it('creates, edits and lists items with derived status', async () => {
    const { itemId } = await world();
    const ctx = await getTeacherContext();
    let [row] = await listLibrary(ctx);
    expect(row).toMatchObject({ id: itemId, type: 'notes', status: 'notshared', difficulty: 'easy', count: 1, source: 'manual' });
    const upd = await updateItemAction({ ...notes, itemId, status: 'draft', title: 'BFS notes v2' });
    expect(upd.ok).toBe(true);
    [row] = await listLibrary(ctx);
    expect(row).toMatchObject({ title: 'BFS notes v2', status: 'draft' });
    const bad = await createItemAction({ ...notes, title: '', body: { type: 'flashcards', cards: [] } });
    expect(bad).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
    if (!bad.ok) expect(Object.keys(bad.error.fieldErrors ?? {})).toEqual(expect.arrayContaining(['title']));
  });

  it('resolves share audiences: batch members plus named students, deduplicated', async () => {
    const { teacher, a, b, c, itemId } = await world();
    const ctx = await getTeacherContext();
    const audience = await resolveAudience(teacher.orgId, [
      { audienceKind: 'batch', batchId: a.batchId, studentId: null },
      { audienceKind: 'student', batchId: null, studentId: a.studentId },
      { audienceKind: 'student', batchId: null, studentId: c.studentId },
    ]);
    expect(new Set(audience)).toEqual(new Set([a.studentId, b.studentId, c.studentId]));

    const shared = await shareAction({ itemIds: [itemId], batchIds: [a.batchId], studentIds: [c.studentId] });
    expect(shared).toMatchObject({ ok: true, data: { shares: 2, students: 3 } });
    // Sharing again with the same batch updates instead of duplicating.
    await shareAction({ itemIds: [itemId], batchIds: [a.batchId], studentIds: [] });
    const detail = await getItemDetail(ctx, itemId);
    expect(detail.shares).toHaveLength(2);
    expect(detail.shares.find((s) => s.audienceKind === 'batch')?.students.map((s) => s.name)).toEqual(['Aarav Patel', 'Sneha Iyer']);

    // Students see it; opening it is tracked; marking done counts.
    actAs(a.user);
    const sctx = await getStudentContext();
    expect((await listStudentContent(sctx)).map((r) => r.id)).toEqual([itemId]);
    await getStudentItem(sctx, itemId);
    expect(await setProgressAction({ itemId, status: 'done' })).toMatchObject({ ok: true });
    actAs(teacher.user);
    const [row] = await listLibrary(await getTeacherContext());
    expect(row).toMatchObject({ status: 'shared', audience: 3, opened: 1, done: 1 });
    expect(row?.batches).toHaveLength(1);

    // Unsharing the batch share removes access for batch-only students but not the named student.
    const batchShare = detail.shares.find((s) => s.audienceKind === 'batch');
    expect(await unshareAction({ shareId: batchShare!.id })).toMatchObject({ ok: true });
    actAs(b.user);
    expect(await loadStudentItems(await getStudentContext())).toHaveLength(0);
    actAs(c.user);
    expect(await loadStudentItems(await getStudentContext())).toHaveLength(1);
  });

  it('hides drafts, items that open later, and deleted items from students', async () => {
    const { teacher, a, itemId } = await world();
    await shareAction({ itemIds: [itemId], batchIds: [a.batchId], studentIds: [], opensAt: new Date(Date.now() + 86_400_000) });
    actAs(a.user);
    expect(await loadStudentItems(await getStudentContext())).toHaveLength(0);
    actAs(teacher.user);
    await shareAction({ itemIds: [itemId], batchIds: [a.batchId], studentIds: [], opensAt: null });
    actAs(a.user);
    expect(await loadStudentItems(await getStudentContext())).toHaveLength(1);
    actAs(teacher.user);
    expect(await deleteItemsAction({ itemIds: [itemId] })).toMatchObject({ ok: true, data: { deleted: 1 } });
    actAs(a.user);
    expect(await loadStudentItems(await getStudentContext())).toHaveLength(0);
  });

  it('only shares with the teacher’s own batches', async () => {
    const { itemId } = await world();
    const other = await makeTeacher({ features: ALL });
    const { batchId } = await createBatch({ orgId: other.orgId, name: 'Not mine', teacherId: other.userId });
    const r = await shareAction({ itemIds: [itemId], batchIds: [batchId], studentIds: [] });
    expect(r).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
    const empty = await shareAction({ itemIds: [itemId], batchIds: [], studentIds: [] });
    expect(empty).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
  });
});

describe('gating and tenancy', () => {
  it('is blocked for the teacher and invisible to students when content_library is off', async () => {
    const { teacher, a, itemId } = await world();
    await shareAction({ itemIds: [itemId], batchIds: [a.batchId], studentIds: [] });
    await setTeacherFeatures(teacher.userId, ['student_portal']);
    actAs(teacher.user);
    expect(await createItemAction(notes)).toMatchObject({ ok: false, error: { code: 'FEATURE_DISABLED' } });
    actAs(a.user);
    expect(await loadStudentItems(await getStudentContext())).toHaveLength(0);
    expect(await setProgressAction({ itemId, status: 'done' })).toMatchObject({ ok: false });
    // Turning it back on restores everything.
    await setTeacherFeatures(teacher.userId, ALL);
    actAs(a.user);
    expect(await loadStudentItems(await getStudentContext())).toHaveLength(1);
  });

  it('platform switch off blocks actions', async () => {
    await world();
    await platformOn(['content_library'], 'off');
    try {
      expect(await createItemAction(notes)).toMatchObject({ ok: false, error: { code: 'FEATURE_DISABLED' } });
    } finally {
      await platformOn(['content_library'], 'on');
    }
  });

  it('denies other workspaces and students outside the audience', async () => {
    const { itemId, a } = await world();
    await shareAction({ itemIds: [itemId], batchIds: [a.batchId], studentIds: [] });
    const other = await makeTeacher({ features: ALL });
    const outsider = await makeStudent({ orgId: other.orgId, teacherId: other.userId });
    actAs(other.user);
    expect(await updateItemAction({ ...notes, itemId })).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    expect(await deleteItemsAction({ itemIds: [itemId] })).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    actAs(outsider.user);
    const sctx = await getStudentContext();
    await expect(getStudentItem(sctx, itemId)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(await setProgressAction({ itemId, status: 'done' })).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    // A classmate in another batch of the same teacher doesn't see it either.
    const { batchId } = await createBatch({ orgId: other.orgId, name: 'x', teacherId: other.userId });
    await enrollStudent({ batchId, studentId: outsider.studentId });
    expect(await loadStudentItems(await getStudentContext())).toHaveLength(0);
  });
});
