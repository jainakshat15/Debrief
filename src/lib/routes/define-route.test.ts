import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createTestDb, type TestDb } from '@/lib/db/test-db';
import { setEnvForTests } from '@/lib/env';
import { actAs, makeTeacher, platformOn } from '@/lib/testing';
import { defineRoute } from '.';

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
});
afterAll(async () => {
  await t.close();
});
afterEach(() => setEnvForTests(null));

const ctx = (params: Record<string, string> = {}) => ({ params: Promise.resolve(params) });

describe('defineRoute', () => {
  const route = defineRoute({
    name: 'test.route',
    auth: 'teacher',
    feature: 'messaging',
    params: z.object({ id: z.string().min(3) }),
    query: z.object({ q: z.string().optional() }),
    body: z.object({ text: z.string().min(1) }),
    handler: async ({ params, query, body, ctx: c }) => ({
      id: params.id,
      q: query.q ?? null,
      text: body.text,
      orgId: c.orgId,
    }),
  });

  it('wraps data in the envelope with a request id', async () => {
    const teacher = await makeTeacher({ features: ['messaging'] });
    await platformOn(['messaging']);
    actAs(teacher.user);
    const res = await route(
      new Request('http://x/api/t/abc?q=hi', { method: 'POST', body: JSON.stringify({ text: 'hello' }) }),
      ctx({ id: 'abc' }),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('x-request-id')).toMatch(/^req_/);
    expect(await res.json()).toEqual({
      ok: true,
      data: { id: 'abc', q: 'hi', text: 'hello', orgId: teacher.orgId },
    });
  });

  it('maps errors to status codes', async () => {
    actAs(null);
    const unauth = await route(
      new Request('http://x/api/t/abc', { method: 'POST', body: '{}' }),
      ctx({ id: 'abc' }),
    );
    expect(unauth.status).toBe(401);

    const teacher = await makeTeacher({ features: [] });
    actAs(teacher.user);
    const off = await route(
      new Request('http://x/api/t/abc', { method: 'POST', body: '{"text":"x"}' }),
      ctx({ id: 'abc' }),
    );
    expect(off.status).toBe(403);
    expect(await off.json()).toMatchObject({
      ok: false,
      error: { code: 'FEATURE_DISABLED', feature: 'messaging' },
    });

    const entitled = await makeTeacher({ features: ['messaging'] });
    actAs(entitled.user);
    const bad = await route(
      new Request('http://x/api/t/a', { method: 'POST', body: 'not json' }),
      ctx({ id: 'a' }),
    );
    expect(bad.status).toBe(422);
    const badParams = await route(
      new Request('http://x/api/t/a', { method: 'POST', body: '{"text":"x"}' }),
      ctx({ id: 'a' }),
    );
    expect(await badParams.json()).toMatchObject({
      error: { code: 'VALIDATION', fieldErrors: { id: expect.any(Array) } },
    });
  });

  it('protects cron routes with the bearer secret', async () => {
    setEnvForTests({ CRON_SECRET: 'super-secret-cron-value' });
    const cron = defineRoute({ name: 'test.cron', auth: 'cron', handler: async () => 'ran' });
    expect((await cron(new Request('http://x/c'), ctx())).status).toBe(401);
    expect(
      (await cron(new Request('http://x/c', { headers: { authorization: 'Bearer nope' } }), ctx())).status,
    ).toBe(401);
    const okRes = await cron(
      new Request('http://x/c', { headers: { authorization: 'Bearer super-secret-cron-value' } }),
      ctx(),
    );
    expect(await okRes.json()).toEqual({ ok: true, data: 'ran' });
  });

  it('passes raw bodies and Responses through', async () => {
    const raw = defineRoute({
      name: 'test.raw',
      auth: 'none',
      rawBody: true,
      maxBodyBytes: 10,
      handler: async ({ body }) => new Response(body.toUpperCase(), { status: 202 }),
    });
    const res = await raw(new Request('http://x/r', { method: 'POST', body: 'abc' }), ctx());
    expect(res.status).toBe(202);
    expect(await res.text()).toBe('ABC');
    const big = await raw(new Request('http://x/r', { method: 'POST', body: 'x'.repeat(50) }), ctx());
    expect(big.status).toBe(422);
  });

  it('checks the platform switch for routes without a caller', async () => {
    const hook = defineRoute({
      name: 'test.hook',
      auth: 'none',
      feature: 'recording',
      handler: async () => 'ok',
    });
    await platformOn(['recording'], 'off');
    expect((await hook(new Request('http://x/h', { method: 'POST' }), ctx())).status).toBe(403);
    await platformOn(['recording'], 'on');
    expect((await hook(new Request('http://x/h', { method: 'POST' }), ctx())).status).toBe(200);
  });
});
