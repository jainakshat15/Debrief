import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { recordings } from '@/db/schema';
import { getTeacherContext } from '@/lib/context';
import { getDb } from '@/lib/db';
import { actAs, createTestDb, makeTeacher, platformOn, type TestDb } from '@/lib/testing';
import { listRecordings, PAGE_SIZE } from './server/library';
import { makeClassWorld } from './testing';

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
  await platformOn();
});
afterAll(() => t.close());

const FEATURES = ['scheduling', 'recording', 'attendance', 'student_portal'] as const;

describe('Recordings page', () => {
  it('lists the teacher’s recordings, newest first, in pages', async () => {
    const world = await makeClassWorld({ features: [...FEATURES] });
    const add = (n: number, more: Partial<typeof recordings.$inferInsert> = {}) => ({
      orgId: world.teacher.orgId,
      classId: world.cls.id,
      status: 'done' as const,
      source: 'extension' as const,
      provider: 'drive',
      startedAt: new Date(Date.UTC(2026, 0, 1, 0, n)),
      ...more,
    });
    await getDb()
      .insert(recordings)
      .values([
        ...Array.from({ length: PAGE_SIZE }, (_, n) => add(n)),
        add(100, { driveFileId: 'f', driveOwnerId: world.teacher.user.id }),
        add(101, { driveFileId: 'f', driveOwnerId: null }),
        add(102, { status: 'deleted' }),
        add(103, { status: 'failed', failureMessage: 'Nobody let the recorder in.' }),
      ]);
    actAs(world.teacher.user);
    const first = await listRecordings(await getTeacherContext(), 1);
    expect(first.pages).toBe(2);
    expect(first.items).toHaveLength(PAGE_SIZE);
    expect(first.items.slice(0, 3).map((i) => [i.status, i.onDevice])).toEqual([
      ['failed', false],
      ['done', false], // someone else's Drive
      ['done', true],
    ]);
    expect(first.items[0]?.problem).toBe('Nobody let the recorder in.');
    expect((await listRecordings(await getTeacherContext(), 2)).items).toHaveLength(3);

    actAs((await makeTeacher({ features: ['scheduling', 'recording'] })).user);
    expect((await listRecordings(await getTeacherContext(), 1)).items).toEqual([]);
  });

  it('refuses when recording is off', async () => {
    actAs((await makeTeacher({ features: ['scheduling'] })).user);
    await expect(getTeacherContext().then((ctx) => listRecordings(ctx, 1))).rejects.toMatchObject({ code: 'FEATURE_DISABLED' });
  });
});
