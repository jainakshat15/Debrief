import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { DELETE as fileDELETE, GET as fileGET, PATCH as filePATCH } from '@/app/api/files/[id]/route';
import { GET as localGET, PUT as localPUT } from '@/app/api/files/local/[key]/route';
import { POST as uploadPOST } from '@/app/api/files/upload-url/route';
import { FILE_PURPOSES } from '@/db/schema';
import { createTestDb, type TestDb } from '@/lib/db/test-db';
import { setEnvForTests } from '@/lib/env';
import { isProtectedPath } from '@/lib/request-path';
import { isMimeAllowed } from '@/lib/storage';
import { actAs, makeStudent, makeTeacher } from '@/lib/testing';
import nextConfig from '../../next.config';

/**
 * Cheap, automated security checks (see also tests/unit/feature-matrix.test.ts for the signed-out / wrong-role /
 * wrong-workspace sweep over every action and route):
 * - response security headers,
 * - protected sections need a session before anything renders,
 * - uploads: content-type allow-lists per purpose (no HTML/SVG/scripts/executables), size limits declared and
 *   enforced on the bytes, signed upload URLs bound to their key,
 * - files of another tenant are invisible (404) for read, confirm and delete.
 */
const ctx = (params: Record<string, string> = {}) => ({ params: Promise.resolve(params) });

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
});
afterAll(async () => {
  await t.close();
});
afterEach(() => setEnvForTests(null));

describe('security headers', () => {
  it('every response carries the hardening headers', async () => {
    const rules = (await nextConfig.headers?.()) ?? [];
    const all = rules.find((r) => r.source === '/:path*');
    expect(all).toBeDefined();
    const h = Object.fromEntries((all?.headers ?? []).map((x) => [x.key.toLowerCase(), x.value]));
    expect(h['x-content-type-options']).toBe('nosniff');
    expect(h['x-frame-options']).toBe('DENY');
    expect(h['referrer-policy']).toBe('strict-origin-when-cross-origin');
    expect(h['permissions-policy']).toMatch(/camera=\(\)/);
    expect(h['cross-origin-opener-policy']).toBe('same-origin');
    expect(h['content-security-policy']).toMatch(/frame-ancestors 'none'/);
    expect(h['content-security-policy']).toMatch(/object-src 'none'/);
    expect(nextConfig.poweredByHeader).toBe(false);
  });
});

describe('protected sections', () => {
  it('teacher, student, admin and institute areas need a session; public pages do not', () => {
    for (const p of [
      '/teach',
      '/teach/classes',
      '/learn',
      '/learn/quizzes/x',
      '/admin',
      '/admin/features',
      '/institute/x',
    ]) {
      expect(isProtectedPath(p), p).toBe(true);
    }
    for (const p of ['/', '/features', '/privacy', '/sign-in', '/sign-up', '/invite/abc', '/teacher', '/learning']) {
      expect(isProtectedPath(p), p).toBe(false);
    }
  });
});

describe('uploads', () => {
  const DANGEROUS = [
    'text/html',
    'application/xhtml+xml',
    'image/svg+xml',
    'application/javascript',
    'text/javascript',
    'application/x-msdownload',
    'application/x-sh',
    'application/octet-stream',
  ];

  it('no purpose accepts HTML, SVG, scripts, executables or unknown binaries', () => {
    for (const purpose of FILE_PURPOSES) {
      for (const mime of DANGEROUS) expect(isMimeAllowed(purpose, mime), `${purpose} ${mime}`).toBe(false);
      // Parameters and case don't sneak past the list.
      expect(isMimeAllowed(purpose, 'TEXT/HTML; charset=utf-8')).toBe(false);
    }
  });

  async function requestUpload(body: Record<string, unknown>) {
    return uploadPOST(
      new Request('http://x/api/files/upload-url', { method: 'POST', body: JSON.stringify(body) }),
      ctx(),
    );
  }

  it('the upload route refuses wrong types, empty and oversized files, and other workspaces', async () => {
    setEnvForTests({
      STORAGE_PROVIDER: 'local-fs',
      LOCAL_FILES_DIR: path.join(os.tmpdir(), `debrief-sec-${Date.now()}`),
      APP_URL: 'http://x',
      MAX_UPLOAD_MB: '1',
    });
    const a = await makeTeacher();
    const b = await makeTeacher();
    actAs(a.user);
    const base = {
      orgId: a.orgId,
      filename: 'x.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 10,
      purpose: 'content',
    };

    const html = await requestUpload({ ...base, filename: 'x.html', mimeType: 'text/html' });
    // VALIDATION maps to 422 Unprocessable Content.
    expect(html.status).toBe(422);
    expect(await html.json()).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
    expect((await requestUpload({ ...base, mimeType: 'image/svg+xml', purpose: 'avatar' })).status).toBe(422);
    expect((await requestUpload({ ...base, sizeBytes: 0 })).status).toBe(422);
    expect((await requestUpload({ ...base, sizeBytes: 2 * 1024 * 1024 })).status).toBe(422);
    expect((await requestUpload({ ...base, purpose: 'nonsense' })).status).toBe(422);
    expect((await requestUpload({ ...base, orgId: b.orgId })).status).toBe(403);
  });

  it('a signed upload URL only writes its own key and never more bytes than declared', async () => {
    setEnvForTests({
      STORAGE_PROVIDER: 'local-fs',
      LOCAL_FILES_DIR: path.join(os.tmpdir(), `debrief-sec-${Date.now()}`),
      APP_URL: 'http://x',
    });
    const a = await makeTeacher();
    actAs(a.user);
    const res = await requestUpload({
      orgId: a.orgId,
      filename: 'notes.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 5,
      purpose: 'content',
      feature: 'content_library',
    });
    const { data } = (await res.json()) as { data: { fileId: string; uploadUrl: string } };
    const url = new URL(data.uploadUrl);
    const key = decodeURIComponent(url.pathname.split('/').pop() ?? '');

    // The signature is bound to the key: the same query string can't write somewhere else.
    const otherKey = key.replace(/[^/]+$/, 'evil.html');
    const elsewhere = await localPUT(
      new Request(
        new URL(url.pathname.replace(/[^/]+$/, encodeURIComponent(otherKey)) + url.search, 'http://x'),
        {
          method: 'PUT',
          body: 'hello',
        },
      ),
      ctx({ key: otherKey }),
    );
    expect(elsewhere.status).toBeGreaterThanOrEqual(400);

    // More bytes than the signed maximum are refused.
    const big = await localPUT(
      new Request(url, {
        method: 'PUT',
        body: 'x'.repeat(5 * 1024 * 1024),
        headers: { 'content-type': 'application/pdf' },
      }),
      ctx({ key }),
    );
    expect(big.status).toBeGreaterThanOrEqual(400);

    // Unsigned reads are refused.
    const unsigned = await localGET(
      new Request(`http://x/api/files/local/${encodeURIComponent(key)}`),
      ctx({ key }),
    );
    expect(unsigned.status).toBeGreaterThanOrEqual(400);
  });

  it('another tenant can neither read, confirm nor delete a file (404, not 403)', async () => {
    setEnvForTests({
      STORAGE_PROVIDER: 'local-fs',
      LOCAL_FILES_DIR: path.join(os.tmpdir(), `debrief-sec-${Date.now()}`),
      APP_URL: 'http://x',
    });
    const a = await makeTeacher();
    const b = await makeTeacher();
    const bStudent = await makeStudent({ orgId: b.orgId, teacherId: b.userId });
    actAs(a.user);
    const res = await requestUpload({
      orgId: a.orgId,
      filename: 'private.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 5,
      purpose: 'content',
      feature: 'content_library',
    });
    const { data } = (await res.json()) as { data: { fileId: string } };
    for (const who of [b.user, bStudent.user]) {
      actAs(who);
      const id = data.fileId;
      expect((await fileGET(new Request(`http://x/api/files/${id}`), ctx({ id }))).status).toBe(404);
      expect(
        (await filePATCH(new Request(`http://x/api/files/${id}`, { method: 'PATCH' }), ctx({ id }))).status,
      ).toBe(404);
      expect(
        (await fileDELETE(new Request(`http://x/api/files/${id}`, { method: 'DELETE' }), ctx({ id }))).status,
      ).toBe(404);
    }
  });
});
