import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setEnvForTests } from '@/lib/env';
import { isAppError } from '@/lib/errors';
import { b64url } from './local-fs';
import {
  buildStorageKey,
  contentDisposition,
  deleteObject,
  getObject,
  getSignedDownloadUrl,
  getSignedUploadUrl,
  headObject,
  putObject,
  readLocalObject,
  resolveLocalPath,
  sanitizeFilename,
  verifyLocalSignature,
  writeLocalObject,
} from './index';

let dir: string;

beforeAll(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'debrief-storage-'));
  setEnvForTests({ STORAGE_PROVIDER: 'local-fs', LOCAL_FILES_DIR: dir, APP_URL: 'http://localhost:3000' });
});

afterAll(() => {
  setEnvForTests(null);
  rmSync(dir, { recursive: true, force: true });
});

async function text(stream: ReadableStream<Uint8Array>): Promise<string> {
  return new Response(stream).text();
}

function parse(url: string) {
  const u = new URL(url);
  const encodedKey = u.pathname.split('/').pop() ?? '';
  return { u, encodedKey };
}

async function caught(fn: () => unknown) {
  try {
    await fn();
  } catch (error) {
    return error;
  }
  throw new Error('expected failure');
}

describe('local-fs storage', () => {
  it('round-trips put/head/get/delete', async () => {
    const key = buildStorageKey({
      orgId: 'org_1',
      purpose: 'content',
      fileId: 'fil_1',
      filename: 'Notes 1.txt',
    });
    await putObject({ key, body: 'hello world', contentType: 'text/plain' });
    expect(await headObject(key)).toEqual({ sizeBytes: 11, contentType: 'text/plain' });
    const obj = await getObject(key);
    expect(await text(obj.body)).toBe('hello world');
    await deleteObject(key);
    expect(await headObject(key)).toBeNull();
    await deleteObject(key); // idempotent
    const missing = await caught(() => getObject(key));
    expect(isAppError(missing) && missing.code).toBe('NOT_FOUND');
  });

  it('accepts streams and generates keys', async () => {
    const stream = new Response('streamed body').body;
    if (!stream) throw new Error('no stream');
    const { key, sizeBytes } = await putObject({ body: stream, contentType: 'text/plain' });
    expect(key).toMatch(/^misc\/fil_/);
    expect(sizeBytes).toBe(13);
  });

  it('signs and verifies download URLs', async () => {
    const key = 'org/org_1/content/fil_2/a.txt';
    await putObject({ key, body: 'abc', contentType: 'text/plain' });
    const url = await getSignedDownloadUrl({ key, filename: 'a.txt', disposition: 'inline' });
    const { u, encodedKey } = parse(url);
    expect(u.origin).toBe('http://localhost:3000');
    expect(u.pathname.startsWith('/api/files/local/')).toBe(true);
    const params = verifyLocalSignature({ op: 'get', encodedKey, searchParams: u.searchParams });
    expect(params).toMatchObject({ key, op: 'get', filename: 'a.txt', disposition: 'inline' });
    expect(await text((await readLocalObject(params.key)).body)).toBe('abc');
  });

  it('rejects tampered, wrong-op and expired signatures', async () => {
    const key = 'org/org_1/content/fil_3/b.txt';
    const url = await getSignedDownloadUrl({ key, expiresInSec: 60 });
    const { u, encodedKey } = parse(url);
    const forbiddenCode = (e: unknown) => isAppError(e) && e.code;

    const otherKey = b64url.encode('org/org_2/content/fil_3/b.txt');
    expect(
      forbiddenCode(
        await caught(() =>
          verifyLocalSignature({ op: 'get', encodedKey: otherKey, searchParams: u.searchParams }),
        ),
      ),
    ).toBe('FORBIDDEN');
    expect(
      forbiddenCode(
        await caught(() => verifyLocalSignature({ op: 'put', encodedKey, searchParams: u.searchParams })),
      ),
    ).toBe('FORBIDDEN');
    const later = new Date(Date.now() + 120_000);
    expect(
      forbiddenCode(
        await caught(() =>
          verifyLocalSignature({ op: 'get', encodedKey, searchParams: u.searchParams, now: later }),
        ),
      ),
    ).toBe('FORBIDDEN');
    const tampered = new URLSearchParams(u.searchParams);
    tampered.set('exp', String(Number(tampered.get('exp')) + 1000));
    expect(
      forbiddenCode(
        await caught(() => verifyLocalSignature({ op: 'get', encodedKey, searchParams: tampered })),
      ),
    ).toBe('FORBIDDEN');
  });

  it('signs uploads with size limits that writeLocalObject enforces', async () => {
    const key = 'org/org_1/submission/fil_4/c.txt';
    const upload = await getSignedUploadUrl({ key, contentType: 'text/plain', sizeBytes: 5 });
    expect(upload.method).toBe('PUT');
    expect(upload.headers['Content-Type']).toBe('text/plain');
    const { u, encodedKey } = parse(upload.url);
    const params = verifyLocalSignature({ op: 'put', encodedKey, searchParams: u.searchParams });
    expect(params.maxBytes).toBe(5);
    await writeLocalObject(params.key, 'abcde', {
      contentType: params.contentType ?? null,
      maxBytes: params.maxBytes,
    });
    const tooBig = await caught(() =>
      writeLocalObject(params.key, 'abcdef', { contentType: 'text/plain', maxBytes: params.maxBytes }),
    );
    expect(isAppError(tooBig) && tooBig.code).toBe('VALIDATION');
    expect(await headObject(key)).toMatchObject({ sizeBytes: 5 });
  });

  it('prevents path traversal', async () => {
    for (const bad of ['../etc/passwd', 'a/../../b', '/abs/path', 'a\\..\\b', 'a//b', 'a/./b', 'C:/x', '']) {
      const error = await caught(() => resolveLocalPath(dir, bad));
      expect(isAppError(error) && error.code).toBe('FORBIDDEN');
    }
    expect(resolveLocalPath(dir, 'org/x/y.txt').startsWith(path.resolve(dir))).toBe(true);
    const error = await caught(() =>
      putObject({ key: '../outside.txt', body: 'x', contentType: 'text/plain' }),
    );
    expect(isAppError(error) && error.code).toBe('FORBIDDEN');
  });
});

describe('keys and filenames', () => {
  it('builds keys', () => {
    expect(
      buildStorageKey({
        orgId: 'org_1',
        purpose: 'recording',
        fileId: 'fil_9',
        filename: 'Class 1 (final).mp4',
      }),
    ).toBe('org/org_1/recording/fil_9/Class-1-(final).mp4');
    expect(buildStorageKey({ orgId: null, purpose: 'logo', fileId: 'fil_9', filename: '../../x.png' })).toBe(
      'org/platform/logo/fil_9/x.png',
    );
  });

  it('sanitises filenames', () => {
    expect(sanitizeFilename('C:\\Users\\me\\report.pdf')).toBe('report.pdf');
    expect(sanitizeFilename('a\u0000b\nc.txt')).toBe('abc.txt');
    expect(sanitizeFilename('...hidden')).toBe('hidden');
    expect(sanitizeFilename('')).toBe('file');
    const long = sanitizeFilename(`${'x'.repeat(300)}.pdf`);
    expect(long.length).toBeLessThanOrEqual(120);
    expect(long.endsWith('.pdf')).toBe(true);
  });

  it('builds content-disposition headers', () => {
    expect(contentDisposition('attachment', 'résumé.pdf')).toBe(
      `attachment; filename="r_sum_.pdf"; filename*=UTF-8''r%C3%A9sum%C3%A9.pdf`,
    );
    expect(contentDisposition('inline')).toBe('inline');
  });
});
