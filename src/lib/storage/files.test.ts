import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from '@/lib/db/test-db';
import { setEnvForTests } from '@/lib/env';
import { isAppError } from '@/lib/errors';
import {
  createFileRecord,
  getFileRow,
  isMimeAllowed,
  markFileReady,
  softDeleteFile,
  validateUpload,
} from './files';
import { headObject, putObject } from './index';

let dir: string;
let testDb: TestDb;

beforeAll(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'debrief-files-'));
  setEnvForTests({ STORAGE_PROVIDER: 'local-fs', LOCAL_FILES_DIR: dir, MAX_UPLOAD_MB: '1' });
});

afterAll(() => {
  setEnvForTests(null);
  rmSync(dir, { recursive: true, force: true });
});

beforeEach(async () => {
  testDb = await createTestDb();
});

afterEach(async () => {
  await testDb.close();
});

function fieldErrors(error: unknown): string[] {
  return isAppError(error) && error.code === 'VALIDATION' ? (error.fieldErrors?.file ?? []) : [];
}

describe('upload validation', () => {
  it('allows mime types per purpose', () => {
    expect(isMimeAllowed('recording', 'video/mp4')).toBe(true);
    expect(isMimeAllowed('recording', 'audio/mpeg')).toBe(true);
    expect(isMimeAllowed('recording', 'application/pdf')).toBe(false);
    expect(isMimeAllowed('submission', 'application/pdf')).toBe(true);
    expect(
      isMimeAllowed('submission', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'),
    ).toBe(true);
    expect(isMimeAllowed('submission', 'image/png')).toBe(true);
    expect(isMimeAllowed('submission', 'application/x-msdownload')).toBe(false);
    expect(isMimeAllowed('avatar', 'image/webp')).toBe(true);
    expect(isMimeAllowed('avatar', 'image/svg+xml')).toBe(false);
    expect(isMimeAllowed('import', 'text/csv; charset=utf-8')).toBe(true);
    expect(isMimeAllowed('import', 'image/png')).toBe(false);
  });

  it('rejects oversized, empty and disallowed files with field errors', () => {
    const run = (sizeBytes: number, mimeType: string) => {
      try {
        validateUpload({ purpose: 'submission', mimeType, sizeBytes, filename: 'a.pdf' });
        return [];
      } catch (error) {
        return fieldErrors(error);
      }
    };
    expect(run(100, 'application/pdf')).toEqual([]);
    expect(run(2 * 1024 * 1024, 'application/pdf')[0]).toMatch(/too large/);
    expect(run(0, 'application/pdf')[0]).toMatch(/empty/);
    expect(run(100, 'application/x-sh')[0]).toMatch(/can't be uploaded/);
  });
});

describe('files table service', () => {
  it('creates a pending row with a signed upload URL, then marks it ready and deletes it', async () => {
    const created = await createFileRecord({
      orgId: null,
      ownerId: null,
      filename: '../Homework 1.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 4,
      purpose: 'submission',
      feature: 'assignments',
    });
    expect(created.file).toMatchObject({
      status: 'pending',
      filename: 'Homework 1.pdf',
      provider: 'local-fs',
      feature: 'assignments',
      purpose: 'submission',
    });
    expect(created.file.storageKey).toBe(`org/platform/submission/${created.file.id}/Homework-1.pdf`);
    expect(created.uploadMethod).toBe('PUT');
    expect(created.uploadUrl).toContain('/api/files/local/');

    const notUploaded = await markFileReady(created.file.id).catch((e: unknown) => e);
    expect(fieldErrors(notUploaded)[0]).toMatch(/couldn't find/);

    await putObject({ key: created.file.storageKey, body: 'PDF!', contentType: 'application/pdf' });
    const ready = await markFileReady(created.file.id);
    expect(ready).toMatchObject({ status: 'ready', sizeBytes: 4 });

    await softDeleteFile(created.file.id);
    expect((await getFileRow(created.file.id))?.status).toBe('deleted');
    expect(await headObject(created.file.storageKey)).toBeNull();
    await softDeleteFile(created.file.id); // idempotent
  });

  it('refuses invalid uploads before touching the database', async () => {
    const error = await createFileRecord({
      orgId: null,
      ownerId: null,
      filename: 'x.exe',
      mimeType: 'application/x-msdownload',
      sizeBytes: 10,
      purpose: 'content',
    }).catch((e: unknown) => e);
    expect(fieldErrors(error).length).toBeGreaterThan(0);
  });

  it('returns null for unknown files and NOT_FOUND when marking them', async () => {
    expect(await getFileRow('fil_missing')).toBeNull();
    const error = await markFileReady('fil_missing').catch((e: unknown) => e);
    expect(isAppError(error) && error.code).toBe('NOT_FOUND');
  });
});
