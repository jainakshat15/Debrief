import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { aiUsage, platformFeatures, topics } from '@/db/schema';
import { createClass } from '@/features/scheduling';
import { clearAiFixtures, getFakeAiRequests, registerAiFixture } from '@/lib/ai';
import { getTeacherContext } from '@/lib/context';
import { getDb } from '@/lib/db';
import { createTestDb, type TestDb } from '@/lib/db/test-db';
import { addDays, toDateKey } from '@/lib/dates';
import { actAs, makeStudent, makeTeacher, platformOn } from '@/lib/testing';
import { setTeacherFeatures } from '@/lib/tenancy';
import { createSubjectAction, proposeImportAction, saveOutlineAction } from '../actions';
import { batchCoverage, getSyllabusTree, SYLLABUS_IMPORT_TASK } from './service';

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
});
afterAll(async () => {
  await t.close();
});
beforeEach(async () => {
  actAs(null);
  await getDb().delete(platformFeatures);
  await platformOn();
});
afterEach(() => clearAiFixtures());

const FEATURES = ['scheduling', 'syllabus', 'student_portal', 'content_library', 'ai_content'] as const;

async function subjectWithOutline() {
  const teacher = await makeTeacher({ features: FEATURES });
  const student = await makeStudent({ orgId: teacher.orgId, teacherId: teacher.userId });
  actAs(teacher.user);
  const created = await createSubjectAction({ name: 'Data Structures', batchIds: [student.batchId] });
  if (!created.ok) throw new Error(created.error.message);
  const subjectId = created.data.subjectId;
  const saved = await saveOutlineAction({
    subjectId,
    chapters: [{ name: 'Graphs', topics: [{ name: 'BFS' }, { name: 'DFS' }, { name: 'Dijkstra' }] }],
  });
  if (!saved.ok) throw new Error(saved.error.message);
  return { teacher, student, subjectId };
}

describe('syllabus outline', () => {
  it('creates, renames, reorders and archives', async () => {
    const { subjectId } = await subjectWithOutline();
    let tree = await getSyllabusTree(await getTeacherContext());
    const graphs = tree.subjects[0]?.chapters[0];
    expect(graphs?.topics.map((x) => x.name)).toEqual(['BFS', 'DFS', 'Dijkstra']);
    const [bfs, dfs, dij] = graphs?.topics ?? [];
    const r = await saveOutlineAction({
      subjectId,
      chapters: [
        { id: graphs?.id, name: 'Graphs I', topics: [{ id: dfs?.id, name: 'DFS' }, { id: bfs?.id, name: 'BFS and the visited set' }] },
        { name: 'Shortest paths', topics: [{ id: dij?.id, name: 'Dijkstra' }, { name: 'Bellman-Ford' }] },
      ],
    });
    expect(r.ok).toBe(true);
    tree = await getSyllabusTree(await getTeacherContext());
    expect(tree.subjects[0]?.chapters.map((c) => [c.name, c.topics.map((x) => x.name)])).toEqual([
      ['Graphs I', ['DFS', 'BFS and the visited set']],
      ['Shortest paths', ['Dijkstra', 'Bellman-Ford']],
    ]);
    const drop = await saveOutlineAction({ subjectId, chapters: [{ id: graphs?.id, name: 'Graphs I', topics: [] }] });
    expect(drop.ok).toBe(true);
    const archived = await getDb().select().from(topics).where(eq(topics.subjectId, subjectId));
    expect(archived.filter((x) => x.archivedAt)).toHaveLength(4);
  });

  it('rejects duplicate subject names and ids from elsewhere', async () => {
    const { subjectId } = await subjectWithOutline();
    const dupe = await createSubjectAction({ name: 'data structures' });
    expect(!dupe.ok && dupe.error.fieldErrors?.name).toBeTruthy();
    const forged = await saveOutlineAction({ subjectId, chapters: [{ id: 'chp_forged', name: 'X', topics: [] }] });
    expect(!forged.ok && forged.error.code).toBe('VALIDATION');
  });
});

describe('AI import', () => {
  it('proposes an outline with the fake AI and diffs it against the subject', async () => {
    const { subjectId } = await subjectWithOutline();
    registerAiFixture(SYLLABUS_IMPORT_TASK, {
      object: {
        subjectName: 'Data Structures',
        chapters: [
          { name: 'graphs', topics: ['BFS', 'Topological sort'] },
          { name: 'Dynamic Programming', topics: ['Memoization', 'Tabulation'] },
        ],
      },
    });
    const r = await proposeImportAction({ subjectId, source: 'text', text: 'Unit 1 Graphs: BFS, topo sort. Unit 2 DP: memo, tabulation.' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.diff).toMatchObject({ newChapters: 1, newTopics: 3, existingTopics: 1 });
    const req = getFakeAiRequests().at(-1);
    expect(req?.task).toBe(SYLLABUS_IMPORT_TASK);
    expect(JSON.stringify(req?.messages)).toContain('Unit 1 Graphs');
    const usage = await getDb().select().from(aiUsage).where(eq(aiUsage.feature, 'syllabus'));
    expect(usage.length).toBeGreaterThan(0);
    const tooShort = await proposeImportAction({ subjectId, source: 'text', text: 'hi' });
    expect(!tooShort.ok && tooShort.error.fieldErrors?.text).toBeTruthy();
  });

  it('is blocked when syllabus is off, and other teachers cannot edit', async () => {
    const { teacher, subjectId } = await subjectWithOutline();
    const other = await makeTeacher({ features: FEATURES });
    actAs(other.user);
    const r = await saveOutlineAction({ subjectId, chapters: [] });
    expect(!r.ok && r.error.code).toBe('NOT_FOUND');
    await setTeacherFeatures(teacher.userId, ['scheduling']);
    actAs(teacher.user);
    const off = await proposeImportAction({ subjectId, source: 'subject' });
    expect(!off.ok && off.error.code).toBe('FEATURE_DISABLED');
    await platformOn(['syllabus'], 'off');
    await setTeacherFeatures(teacher.userId, FEATURES);
    actAs(teacher.user);
    await expect(getSyllabusTree(await getTeacherContext())).rejects.toMatchObject({ code: 'FEATURE_DISABLED' });
  });
});

describe('coverage', () => {
  it('counts topics taught by past classes and planned by upcoming ones', async () => {
    const { student } = await subjectWithOutline();
    const ctx = await getTeacherContext();
    const tree = await getSyllabusTree(ctx);
    const chapter = tree.subjects[0]?.chapters[0];
    const [bfs, dfs] = chapter?.topics ?? [];
    const r = await createClass(ctx, {
      title: 'Graphs',
      batchIds: [student.batchId],
      chapterId: chapter?.id,
      topicIds: [bfs?.id ?? '', dfs?.id ?? ''],
      date: toDateKey(addDays(new Date(), 2), 'Asia/Kolkata'),
      time: '10:00',
      durationMin: 60,
    });
    expect(r.classIds).toHaveLength(1);
    let cov = await batchCoverage(ctx, student.batchId);
    expect(cov.subjects[0]?.chapters[0]?.topics.map((x) => x.state)).toEqual(['planned', 'planned', 'not_yet']);
    const { classes } = await import('@/db/schema');
    await getDb().update(classes).set({ status: 'ready' });
    cov = await batchCoverage(ctx, student.batchId);
    expect(cov.subjects[0]).toMatchObject({ taught: 2, total: 3 });
  });
});
