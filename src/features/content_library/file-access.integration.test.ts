import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { batches, batchTeachers, contentItems, contentShares, files } from '@/db/schema';
import { getDb } from '@/lib/db';
import { createTestDb, type TestDb } from '@/lib/db/test-db';
import { makeStudent, makeTeacher, platformOn } from '@/lib/testing';
import { canReadFile } from './file-access';

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
  await platformOn();
});
afterAll(async () => {
  await t.close();
});

describe('content file access (review, low)', () => {
  it("needs the item's teacher to still teach the student in a batch that isn't archived", async () => {
    const teacher = await makeTeacher({ features: ['content_library', 'student_portal'] });
    const s = await makeStudent({ orgId: teacher.orgId, teacherId: teacher.userId });
    const db = getDb();
    const [file] = await db
      .insert(files)
      .values({
        orgId: teacher.orgId,
        ownerId: teacher.userId,
        provider: 'local-fs',
        storageKey: 'k/notes.pdf',
        filename: 'notes.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 10,
        purpose: 'content',
        status: 'ready',
        feature: 'content_library',
      })
      .returning();
    const [item] = await db
      .insert(contentItems)
      .values({ orgId: teacher.orgId, ownerId: teacher.userId, type: 'file', status: 'ready', title: 'Notes', fileId: file!.id })
      .returning();
    await db.insert(contentShares).values({
      orgId: teacher.orgId,
      contentItemId: item!.id,
      audienceKind: 'batch',
      batchId: s.batchId,
      sharedById: teacher.userId,
    });
    const req = {
      file: { id: file!.id, orgId: teacher.orgId, ownerId: teacher.userId, purpose: 'content', feature: 'content_library' },
      viewer: { userId: s.userId, isPlatformAdmin: false },
    };
    expect(await canReadFile(req)).toBe(true);

    // The teacher stops teaching the batch.
    await db.delete(batchTeachers).where(eq(batchTeachers.batchId, s.batchId));
    expect(await canReadFile(req)).toBe(false);
    await db.insert(batchTeachers).values({ batchId: s.batchId, userId: teacher.userId, orgId: teacher.orgId });
    expect(await canReadFile(req)).toBe(true);

    // The batch is archived.
    await db.update(batches).set({ archivedAt: new Date() }).where(eq(batches.id, s.batchId));
    expect(await canReadFile(req)).toBe(false);
  });
});
