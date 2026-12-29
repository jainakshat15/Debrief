import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { files } from '@/db/schema';
import { clearAiFixtures, getFakeAiRequests, registerAiFixture, type AiContentPart } from '@/lib/ai';
import { getDb } from '@/lib/db';
import { createTestDb, type TestDb } from '@/lib/db/test-db';
import { markFileReady, putObject } from '@/lib/storage';
import { actAs, makeTeacher, platformOn } from '@/lib/testing';
import { setTeacherFeatures } from '@/lib/tenancy';
import { proposeImportAction, requestImportUploadAction } from '../actions';
import { MAX_SYLLABUS_SCAN_BYTES } from '../lib/extract-text';
import { SYLLABUS_IMPORT_TASK } from './service';

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
  await platformOn();
});
afterAll(async () => {
  await t.close();
});
beforeEach(() => actAs(null));
afterEach(() => clearAiFixtures());

const FEATURES = ['syllabus', 'content_library', 'ai_content'] as const;
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const PDF = new TextEncoder().encode('%PDF-1.4 scanned page');

/** Teacher uploads a scan the way the dialog does: upload slot → bytes → confirm. */
async function uploadScan(filename: string, mimeType: string, bytes: Uint8Array) {
  const slot = await requestImportUploadAction({ filename, mimeType, sizeBytes: bytes.byteLength });
  if (!slot.ok) throw new Error(slot.error.message);
  const [row] = await getDb().select().from(files).where(eq(files.id, slot.data.fileId));
  if (!row) throw new Error('no file row');
  await putObject({ key: row.storageKey, body: bytes, contentType: mimeType });
  await markFileReady(row.id);
  return row.id;
}

const outline = {
  subjectName: 'Physics',
  chapters: [{ name: 'Motion', topics: ['Velocity', 'Acceleration'] }],
};

describe('syllabus import from scans and photos (multimodal AI)', () => {
  it('a photo is sent as an image part and the upload is removed afterwards', async () => {
    const teacher = await makeTeacher({ features: FEATURES });
    actAs(teacher.user);
    const fileId = await uploadScan('page.png', 'image/png', PNG);
    registerAiFixture(SYLLABUS_IMPORT_TASK, { object: outline });

    const r = await proposeImportAction({ subjectName: 'Physics', source: 'file', fileId });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.diff.chapters).toHaveLength(1);

    const content = getFakeAiRequests().at(-1)?.messages.at(-1)?.content;
    expect(Array.isArray(content)).toBe(true);
    const parts = content as AiContentPart[];
    expect(parts[0]).toMatchObject({ type: 'text' });
    expect(parts[1]).toEqual({
      type: 'image',
      url: `data:image/png;base64,${Buffer.from(PNG).toString('base64')}`,
    });

    const [row] = await getDb().select().from(files).where(eq(files.id, fileId));
    expect(row?.status).toBe('deleted');
  });

  it('a scanned PDF is sent as a file part', async () => {
    const teacher = await makeTeacher({ features: FEATURES });
    actAs(teacher.user);
    const fileId = await uploadScan('syllabus.pdf', 'application/pdf', PDF);
    registerAiFixture(SYLLABUS_IMPORT_TASK, { object: outline });
    const r = await proposeImportAction({ subjectName: 'Physics', source: 'file', fileId });
    expect(r.ok).toBe(true);
    const parts = getFakeAiRequests().at(-1)?.messages.at(-1)?.content as AiContentPart[];
    expect(parts[1]).toEqual({
      type: 'file',
      filename: 'syllabus.pdf',
      data: `data:application/pdf;base64,${Buffer.from(PDF).toString('base64')}`,
    });
  });

  it('rejects other types and files over the size cap with clear copy', async () => {
    const teacher = await makeTeacher({ features: FEATURES });
    actAs(teacher.user);
    const gif = await requestImportUploadAction({ filename: 'x.gif', mimeType: 'image/gif', sizeBytes: 10 });
    expect(!gif.ok && gif.error.fieldErrors?.file?.[0]).toMatch(/PDF or a photo/);
    const big = await requestImportUploadAction({
      filename: 'big.pdf',
      mimeType: 'application/pdf',
      sizeBytes: MAX_SYLLABUS_SCAN_BYTES + 1,
    });
    expect(!big.ok && big.error.fieldErrors?.file?.[0]).toMatch(/up to 8 MB/);
  });

  it('an upload that never finished asks to upload again', async () => {
    const teacher = await makeTeacher({ features: FEATURES });
    actAs(teacher.user);
    const slot = await requestImportUploadAction({
      filename: 'p.png',
      mimeType: 'image/png',
      sizeBytes: PNG.byteLength,
    });
    if (!slot.ok) throw new Error(slot.error.message);
    const r = await proposeImportAction({ subjectName: 'Physics', source: 'file', fileId: slot.data.fileId });
    expect(!r.ok && r.error.fieldErrors?.file?.[0]).toMatch(/Upload the file again/);
  });

  it("another teacher can't use someone else's upload, and it is blocked when syllabus is off", async () => {
    const owner = await makeTeacher({ features: FEATURES });
    actAs(owner.user);
    const fileId = await uploadScan('page.png', 'image/png', PNG);

    const other = await makeTeacher({ features: FEATURES });
    actAs(other.user);
    const stolen = await proposeImportAction({ subjectName: 'Physics', source: 'file', fileId });
    expect(!stolen.ok && stolen.error.code).toBe('NOT_FOUND');

    await setTeacherFeatures(owner.userId, []);
    actAs(owner.user);
    const off = await requestImportUploadAction({ filename: 'p.png', mimeType: 'image/png', sizeBytes: 10 });
    expect(!off.ok && off.error.code).toBe('FEATURE_DISABLED');
  });
});
