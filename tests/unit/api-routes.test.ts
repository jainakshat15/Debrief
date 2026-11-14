import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { GET as cronGET } from '@/app/api/cron/jobs/route';
import { DELETE as fileDELETE, GET as fileGET, PATCH as filePATCH } from '@/app/api/files/[id]/route';
import { GET as localGET, PUT as localPUT } from '@/app/api/files/local/[key]/route';
import { POST as uploadPOST } from '@/app/api/files/upload-url/route';
import { GET as healthGET } from '@/app/api/health/route';
import { POST as recallPOST } from '@/app/api/webhooks/recall/route';
import { jobs, webhookEvents } from '@/db/schema';
import { getDb } from '@/lib/db';
import { createTestDb, type TestDb } from '@/lib/db/test-db';
import { setEnvForTests } from '@/lib/env';
import { fakeWebhookEvent, signRecallWebhook } from '@/lib/recall';
import { actAs, makeStudent, makeTeacher, platformOn } from '@/lib/testing';
import os from 'node:os';
import path from 'node:path';

const SECRET = `whsec_${Buffer.from('a-test-webhook-signing-key-32bytes!').toString('base64')}`;
const ctx = (params: Record<string, string> = {}) => ({ params: Promise.resolve(params) });

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
});
afterAll(async () => {
  await t.close();
});
afterEach(() => setEnvForTests(null));

describe('/api/health', () => {
  it('reports database status and version', async () => {
    const res = await healthGET(new Request('http://x/api/health'), ctx());
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, data: { status: 'ok', db: 'ok' } });
  });
});

describe('/api/webhooks/recall', () => {
  async function deliver(body: unknown, id = `msg_${Math.random().toString(36).slice(2)}`, secret = SECRET) {
    const rawBody = JSON.stringify(body);
    const headers = signRecallWebhook({ secret, rawBody, id });
    return recallPOST(
      new Request('http://x/api/webhooks/recall', { method: 'POST', body: rawBody, headers }),
      ctx(),
    );
  }

  it('verifies, stores once and enqueues the recording job idempotently', async () => {
    setEnvForTests({ RECALL_WEBHOOK_SECRET: SECRET });
    await platformOn(['recording']);
    const teacher = await makeTeacher({ features: ['scheduling', 'recording'] });
    const event = fakeWebhookEvent({
      event: 'bot.done',
      botId: 'bot_123',
      metadata: { orgId: teacher.orgId, teacherId: teacher.userId },
    });
    const first = await deliver(event, 'msg_fixed_1');
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual({ ok: true, data: { received: true, duplicate: false } });
    const again = await deliver(event, 'msg_fixed_1');
    expect(await again.json()).toEqual({ ok: true, data: { received: true, duplicate: true } });

    const stored = await getDb()
      .select()
      .from(webhookEvents)
      .where(eq(webhookEvents.externalId, 'msg_fixed_1'));
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({ provider: 'recall', eventType: 'bot.done', orgId: teacher.orgId });
    const queued = await getDb().select().from(jobs).where(eq(jobs.name, 'recording.webhook'));
    expect(queued).toHaveLength(1);
    expect(queued[0]).toMatchObject({
      teacherId: teacher.userId,
      orgId: teacher.orgId,
      payload: { webhookEventId: stored[0]!.id },
    });
    expect(stored[0]?.jobId).toBe(queued[0]?.id);
  });

  it('rejects bad signatures and works only when the platform switch is on', async () => {
    setEnvForTests({ RECALL_WEBHOOK_SECRET: SECRET });
    await platformOn(['recording']);
    const bad = await deliver(
      fakeWebhookEvent({ event: 'bot.done', botId: 'b' }),
      undefined,
      `whsec_${Buffer.from('another-key').toString('base64')}`,
    );
    expect(bad.status).toBe(401);
    await platformOn(['recording'], 'off');
    const off = await deliver(fakeWebhookEvent({ event: 'bot.done', botId: 'b' }));
    expect(off.status).toBe(403);
  });
});

describe('/api/cron/jobs', () => {
  it('requires the cron secret and drains', async () => {
    setEnvForTests({ CRON_SECRET: 'cron-secret-for-tests' });
    expect((await cronGET(new Request('http://x/api/cron/jobs'), ctx())).status).toBe(401);
    const res = await cronGET(
      new Request('http://x/api/cron/jobs', { headers: { authorization: 'Bearer cron-secret-for-tests' } }),
      ctx(),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, data: { claimed: expect.any(Number) } });
  });
});

describe('/api/files (local-fs provider)', () => {
  it('uploads, confirms, downloads and enforces access', async () => {
    setEnvForTests({
      STORAGE_PROVIDER: 'local-fs',
      LOCAL_FILES_DIR: path.join(os.tmpdir(), `debrief-files-${Date.now()}`),
      APP_URL: 'http://x',
    });
    const teacher = await makeTeacher();
    const s = await makeStudent({ orgId: teacher.orgId, teacherId: teacher.userId });
    actAs(teacher.user);

    const created = await uploadPOST(
      new Request('http://x/api/files/upload-url', {
        method: 'POST',
        body: JSON.stringify({
          orgId: teacher.orgId,
          filename: 'notes.pdf',
          mimeType: 'application/pdf',
          sizeBytes: 5,
          purpose: 'content',
          feature: 'content_library',
        }),
      }),
      ctx(),
    );
    expect(created.status).toBe(200);
    const { data } = (await created.json()) as { data: { fileId: string; uploadUrl: string } };
    const putUrl = new URL(data.uploadUrl);
    const key = decodeURIComponent(putUrl.pathname.split('/').pop() ?? '');
    const put = await localPUT(
      new Request(putUrl, { method: 'PUT', body: 'hello', headers: { 'content-type': 'application/pdf' } }),
      ctx({ key }),
    );
    expect(put.status).toBe(200);

    const confirm = await filePATCH(
      new Request(`http://x/api/files/${data.fileId}`, { method: 'PATCH' }),
      ctx({ id: data.fileId }),
    );
    expect(await confirm.json()).toMatchObject({ ok: true, data: { status: 'ready', sizeBytes: 5 } });

    const download = await fileGET(
      new Request(`http://x/api/files/${data.fileId}`),
      ctx({ id: data.fileId }),
    );
    expect(download.status).toBe(302);
    const location = new URL(download.headers.get('location') ?? '', 'http://x');
    const got = await localGET(
      new Request(location),
      ctx({ key: decodeURIComponent(location.pathname.split('/').pop() ?? '') }),
    );
    expect(await got.text()).toBe('hello');

    // A student without a module grant can't see the teacher's file.
    actAs(s.user);
    expect(
      (await fileGET(new Request(`http://x/api/files/${data.fileId}`), ctx({ id: data.fileId }))).status,
    ).toBe(404);
    expect(
      (
        await fileDELETE(
          new Request(`http://x/api/files/${data.fileId}`, { method: 'DELETE' }),
          ctx({ id: data.fileId }),
        )
      ).status,
    ).toBe(403);

    // Students can't upload into a workspace they don't belong to.
    const other = await makeTeacher();
    const denied = await uploadPOST(
      new Request('http://x/api/files/upload-url', {
        method: 'POST',
        body: JSON.stringify({
          orgId: other.orgId,
          filename: 'a.pdf',
          mimeType: 'application/pdf',
          sizeBytes: 5,
          purpose: 'submission',
        }),
      }),
      ctx(),
    );
    expect(denied.status).toBe(403);

    // Tampered local signature.
    const tampered = new URL(location);
    tampered.searchParams.set('exp', String(Number(tampered.searchParams.get('exp')) + 1000));
    const forged = await localGET(
      new Request(tampered),
      ctx({ key: decodeURIComponent(tampered.pathname.split('/').pop() ?? '') }),
    );
    expect(forged.status).toBe(403);

    actAs(teacher.user);
    expect(
      (
        await fileDELETE(
          new Request(`http://x/api/files/${data.fileId}`, { method: 'DELETE' }),
          ctx({ id: data.fileId }),
        )
      ).status,
    ).toBe(200);
  });
});
