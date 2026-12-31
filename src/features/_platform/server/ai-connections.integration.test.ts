import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { aiConnections, aiLocalRequests, aiUsage, jobs, orgFeaturePolicies, platformFeatures } from '@/db/schema';
/* eslint-disable no-restricted-imports -- the test drives the real routes */
import { POST as answerRoute } from '@/app/api/desktop/ai/work/[id]/route';
import { POST as workRoute } from '@/app/api/desktop/ai/work/route';
/* eslint-enable no-restricted-imports */
import { ai, aiCallerForTeacher, setAiPreCallGuard } from '@/lib/ai';
import { inputCharsFor, setCloudFetchForTests } from '@/lib/ai/connections';
import { answerLocalWork, claimLocalWork, waitingLocalWork } from '@/lib/ai/local';
import { getDb } from '@/lib/db';
import { limitReached } from '@/lib/errors';
import { resolveEffectiveFeatures } from '@/lib/features';
import { AI_FEATURES } from '@/lib/features/catalog';
import { createJobRegistry, defineJob, drainJobs, enqueue } from '@/lib/jobs';
import { actAs, createTestDb, makeInstitute, makeTeacher, type TestDb } from '@/lib/testing';
import {
  connectCloudAi,
  connectLocalAi,
  listAiConnections,
  pauseOwnAi,
  removeAiConnection,
  useAiConnection as switchTo,
} from './ai-connections';
import { saveFeatureSelection } from './account';
import { switchOnStarterPack } from '@/lib/features/launch';

// Hidden for now; it has to keep working for when it comes back.
vi.mock('@/lib/ai/cloud', async (original) => ({ ...(await original<object>()), CLOUD_AI_OFFERED: true }));

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
});
afterAll(() => t.close());
beforeEach(async () => {
  await getDb().delete(jobs);
  await getDb().delete(platformFeatures);
  await switchOnStarterPack(getDb()); // as in production: everything on except AI
});
afterEach(() => {
  setCloudFetchForTests(undefined);
  setAiPreCallGuard(null);
});

const completion = (content: string) => ({
  id: 'gen',
  model: 'some-model',
  choices: [{ finish_reason: 'stop', message: { content } }],
  usage: { prompt_tokens: 10, completion_tokens: 5 },
});
const cloud = (status: number, body: unknown, seen: { url: string; key: string | null; body: string }[] = []) =>
  setCloudFetchForTests(async (url, init) => {
    const headers = new Headers(init?.headers);
    seen.push({ url: String(url), key: headers.get('authorization') ?? headers.get('x-api-key'), body: String(init?.body) });
    return new Response(JSON.stringify(body), { status });
  });
/** The same answer the way the engine streams it. */
const sse = (content: string) =>
  [
    { choices: [{ delta: { content: content.slice(0, 3) } }] },
    { choices: [{ delta: { content: content.slice(3) }, finish_reason: 'stop' }] },
    { choices: [], usage: { prompt_tokens: 10, completion_tokens: 5 } },
  ]
    .map((c) => `data: ${JSON.stringify(c)}\n\n`)
    .join('') + 'data: [DONE]\n\n';
const claim = (userId: string) => claimLocalWork(userId, { builtin: ['balanced'], ollama: ['gemma4:e4b-it-qat'] });
const LOCAL = { runtime: 'builtin' as const, model: 'balanced', label: 'Debrief Balanced', contextTokens: 16_384 };
const effective = async (userId: string, orgId: string) => (await resolveEffectiveFeatures({ userId, orgId })).effective;
const aiOn = async (userId: string, orgId: string) => {
  const on = await effective(userId, orgId);
  return AI_FEATURES.filter((k) => on.has(k)).length;
};
const answerOf = z.object({ n: z.number() });
const askObject = async (userId: string) =>
  ai.generateObject({ feature: 'summaries', task: 'summaries.x', caller: await aiCallerForTeacher(userId, null), schema: answerOf, prompt: 'How many?' });

describe('a key of their own', () => {
  it('is checked, stored encrypted, and turns every AI feature on until it is removed', async () => {
    const a = await makeTeacher({ features: ['scheduling'] });
    const other = await makeTeacher({ features: ['scheduling'] });
    expect(await aiOn(a.user.id, a.orgId)).toBe(0);
    const seen: Parameters<typeof cloud>[2] = [];
    cloud(200, completion('OK'), seen);
    await connectCloudAi(a.user.id, { provider: 'gemini', model: 'gemini-3.5-flash-lite', apiKey: 'AQ.secret-1234' });
    expect(seen[0]).toMatchObject({ key: 'Bearer AQ.secret-1234' });
    expect(await aiOn(a.user.id, a.orgId)).toBe(AI_FEATURES.length);
    expect(await aiOn(other.user.id, other.orgId)).toBe(0);

    const [row] = await getDb().select().from(aiConnections).where(eq(aiConnections.userId, a.user.id));
    expect(row?.secretEnc).not.toContain('secret');
    const [view] = await listAiConnections(a.user.id);
    expect(view).toMatchObject({ active: true, keyHint: '1234', modelName: 'Gemini 3.5 Flash-Lite' });
    expect(JSON.stringify(view)).not.toContain('secret');

    // Other choices of the teacher survive switching the AI off and on again.
    await removeAiConnection(a.user.id, 'gemini');
    expect(await aiOn(a.user.id, a.orgId)).toBe(0);
    await saveFeatureSelection({ userId: a.user.id, orgId: a.orgId }, ['scheduling', 'summaries']);
    await connectCloudAi(a.user.id, { provider: 'gemini', model: 'gemini-helium', apiKey: 'AQ.2' });
    expect(await aiOn(a.user.id, a.orgId)).toBe(AI_FEATURES.length);
  });

  it('is refused with a clear reason and changes nothing', async () => {
    const a = await makeTeacher({ features: ['scheduling'] });
    cloud(401, { error: { message: 'no' } });
    await expect(connectCloudAi(a.user.id, { provider: 'openai', model: 'gpt-6-luna', apiKey: 'sk-x' })).rejects.toMatchObject({
      code: 'VALIDATION',
      fieldErrors: { apiKey: [expect.stringContaining('didn’t accept your key')] },
    });
    expect(await listAiConnections(a.user.id)).toEqual([]);
  });

  it('answers for the teacher without our budget or cost, and says when it stops working', async () => {
    const a = await makeTeacher({ features: ['scheduling'] });
    const seen: Parameters<typeof cloud>[2] = [];
    cloud(200, completion('{"n":4}'), seen);
    await connectCloudAi(a.user.id, { provider: 'groq', model: 'openai/gpt-oss-120b', apiKey: 'gsk_1' });
    setAiPreCallGuard(async () => {
      throw limitReached('Budget used up');
    });
    expect((await askObject(a.user.id)).object).toEqual({ n: 4 });
    expect(JSON.parse(seen.at(-1)?.body ?? '{}')).toMatchObject({ model: 'openai/gpt-oss-120b' });
    const [use] = await getDb().select().from(aiUsage).where(eq(aiUsage.teacherId, a.user.id));
    expect(use).toMatchObject({ provider: 'groq', costMicroUsd: 0, totalTokens: 15 });

    cloud(401, {});
    await expect(askObject(a.user.id)).rejects.toThrow(/didn’t accept your key/);
    expect((await listAiConnections(a.user.id))[0]?.problem).toMatch(/didn’t accept/);
    cloud(200, completion('{"n":4}'));
    await askObject(a.user.id);
    expect((await listAiConnections(a.user.id))[0]?.problem).toBeNull();
  });

  it('keeps only one in use and can switch between them', async () => {
    const a = await makeTeacher({ features: ['scheduling'] });
    cloud(200, completion('OK'));
    await connectCloudAi(a.user.id, { provider: 'gemini', model: 'gemini-helium', apiKey: 'g' });
    await connectCloudAi(a.user.id, { provider: 'openai', model: 'gpt-6-luna', apiKey: 'o' });
    const active = async () => (await listAiConnections(a.user.id)).filter((c) => c.active).map((c) => c.provider);
    expect(await active()).toEqual(['openai']);
    await switchTo(a.user.id, 'gemini');
    expect(await active()).toEqual(['gemini']);
    await expect(switchTo(a.user.id, 'mistral')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await pauseOwnAi(a.user.id);
    expect(await aiOn(a.user.id, a.orgId)).toBe(0);
  });

  it('does not get around an institute that blocks a feature', async () => {
    const a = await makeTeacher({ features: ['scheduling'] });
    const { orgId } = await makeInstitute(a.user.id);
    await getDb().insert(orgFeaturePolicies).values({ orgId, featureKey: 'assistant', allowed: false });
    cloud(200, completion('OK'));
    await connectCloudAi(a.user.id, { provider: 'openai', model: 'gpt-6-luna', apiKey: 'o' });
    const on = await effective(a.user.id, orgId);
    expect(on.has('summaries')).toBe(true);
    expect(on.has('assistant')).toBe(false);
  });
});

describe("a model on the teacher's computer", () => {
  it('passes a question to the app and the answer back', async () => {
    const a = await makeTeacher({ features: ['scheduling'] });
    const other = await makeTeacher({ features: ['scheduling'] });
    expect(await claim(a.user.id)).toEqual({ on: false, work: null });
    await connectLocalAi(a.user.id, LOCAL);
    expect(await aiOn(a.user.id, a.orgId)).toBe(AI_FEATURES.length);

    const asked = askObject(a.user.id);
    await expect.poll(() => waitingLocalWork(a.user.id)).toBe(1);
    await connectLocalAi(other.user.id, LOCAL);
    expect((await claim(other.user.id)).work).toBeNull();

    // Their other computer doesn't have this model.
    expect(await claimLocalWork(a.user.id, { builtin: ['quick'], ollama: ['balanced'] })).toEqual({ on: false, work: null });
    actAs(a.user);
    const res = await workRoute(new Request('http://x/api/desktop/ai/work', { method: 'POST', body: JSON.stringify({ builtin: ['balanced'], ollama: [] }) }), { params: Promise.resolve({}) });
    const { data } = (await res.json()) as { data: Awaited<ReturnType<typeof claimLocalWork>> };
    const work = data.work;
    if (!work) throw new Error('no work');
    expect(work.path).toBe('/v1/chat/completions');
    expect(work.body).toMatchObject({ reasoning_budget_tokens: 0, response_format: { type: 'json_schema' } });
    expect((await claim(a.user.id)).work).toBeNull(); // given out once
    expect(await answerLocalWork(other.user.id, work.id, { turn: 1, add: 'x', done: true })).toEqual({ wanted: false });

    await answerRoute(
      new Request('http://x', { method: 'POST', body: JSON.stringify({ turn: 1, at: 0, add: sse('{"n":7}'), done: true }) }),
      { params: Promise.resolve({ id: work.id }) },
    );
    expect(await asked).toMatchObject({ object: { n: 7 }, model: 'Debrief Balanced' });
    expect(await getDb().select().from(aiLocalRequests).where(eq(aiLocalRequests.userId, a.user.id))).toEqual([]);
  });

  it('streams from Ollama, with tool calls', async () => {
    const a = await makeTeacher({ features: ['scheduling'] });
    await connectLocalAi(a.user.id, { ...LOCAL, runtime: 'ollama', model: 'gemma4:e4b-it-qat' });
    const { events, final } = ai.stream({
      feature: 'assistant',
      task: 'assistant.chat',
      caller: await aiCallerForTeacher(a.user.id, null),
      prompt: 'Hello',
      tools: [{ name: 'find', description: 'Find', parameters: z.object({ q: z.string() }) }],
    });
    const text: string[] = [];
    const reading = (async () => {
      for await (const e of events) if (e.type === 'text') text.push(e.delta);
    })();
    await expect.poll(() => waitingLocalWork(a.user.id)).toBe(1);
    const { work } = await claim(a.user.id);
    if (!work) throw new Error('no work');
    expect(work).toMatchObject({ path: '/api/chat', body: { think: false, truncate: false, options: { num_ctx: 16_384 } } });
    const line = (o: unknown) => `${JSON.stringify(o)}\n`;
    await answerLocalWork(a.user.id, work.id, { turn: 1, add: line({ message: { content: 'Hi ' } }) + '{"message":{"con' });
    await expect.poll(() => text).toEqual(['Hi ']);
    await answerLocalWork(a.user.id, work.id, {
      turn: 1,
      at: (line({ message: { content: 'Hi ' } }) + '{"message":{"con').length,
      add: `tent":"there"}}\n${line({ message: { tool_calls: [{ function: { name: 'find', arguments: { q: 'x' } } }] } })}${line({ done: true, done_reason: 'stop', prompt_eval_count: 4, eval_count: 2 })}`,
      done: true,
    });
    await reading;
    expect(text.join('')).toBe('Hi there');
    expect(await final).toMatchObject({
      finishReason: 'tool_calls',
      toolCalls: [{ name: 'find', arguments: '{"q":"x"}' }],
      usage: { totalTokens: 6 },
    });
  });

  it('tells people at the page when the app is closed, and refuses pictures', async () => {
    const a = await makeTeacher({ features: ['scheduling'] });
    await connectLocalAi(a.user.id, LOCAL);
    const caller = await aiCallerForTeacher(a.user.id, null);
    await expect(
      ai.generate({ feature: 'syllabus', task: 't', caller, prompt: [{ type: 'image', url: 'https://x.test/a.png' }] }),
    ).rejects.toThrow(/can’t read pictures/);
    await expect(ai.generate({ feature: 'summaries', task: 't', caller, prompt: 'word '.repeat(30_000) })).rejects.toThrow(
      /too much text/,
    );
    await getDb().update(aiConnections).set({ lastSeenAt: new Date(0) });
    await expect(ai.generate({ feature: 'summaries', task: 't', caller, prompt: 'Hi' })).rejects.toThrow(/Open the Debrief app/);
    expect(await inputCharsFor(a.user.id, 120_000)).toBeLessThan(20_000);
    expect(await inputCharsFor('nobody', 120_000)).toBe(120_000);
  });

  it('a background job waits without using up attempts, and each answer is asked for once', async () => {
    const a = await makeTeacher({ features: ['scheduling'] });
    await connectLocalAi(a.user.id, LOCAL);
    await getDb().update(aiConnections).set({ lastSeenAt: null }); // the app may be closed
    let runs = 0;
    const job = defineJob({
      name: 'test.local',
      schema: z.object({}),
      maxAttempts: 1,
      handler: async (_p, ctx) => {
        runs++;
        const caller = await aiCallerForTeacher(ctx.teacherId ?? '', null);
        const ask = (prompt: string) =>
          ai.generateObject({ feature: 'summaries', task: 'summaries.x', caller, schema: answerOf, prompt });
        return (await ask('one')).object.n + (await ask('two')).object.n;
      },
    });
    const registry = createJobRegistry([job]);
    const { id } = await enqueue(job, {}, { teacherId: a.user.id });
    const state = async () => (await getDb().select().from(jobs).where(eq(jobs.id, id)))[0];
    expect((await drainJobs(registry)).waiting).toBe(1);
    expect(await state()).toMatchObject({ status: 'queued', attempts: 0 });
    expect((await drainJobs(registry)).claimed).toBe(0); // asleep until the answer comes

    for (const n of [2, 3]) {
      const { work } = await claim(a.user.id);
      if (!work) throw new Error('no work');
      await answerLocalWork(a.user.id, work.id, { turn: work.turn, add: sse(`{"n":${n}}`), done: true });
      await drainJobs(registry);
    }
    expect(await state()).toMatchObject({ status: 'succeeded', result: 5 });
    expect(runs).toBe(3);
    expect(await getDb().select().from(aiLocalRequests).where(eq(aiLocalRequests.jobId, id))).toEqual([]);
  });

  it('gives a question out again when the app goes silent, but not for ever', async () => {
    const a = await makeTeacher({ features: ['scheduling'] });
    await connectLocalAi(a.user.id, LOCAL);
    const asked = askObject(a.user.id);
    asked.catch(() => undefined);
    await expect.poll(() => waitingLocalWork(a.user.id)).toBe(1);
    for (let i = 0; i < 3; i++) {
      expect((await claim(a.user.id)).work).not.toBeNull();
      await getDb().update(aiLocalRequests).set({ heartbeatAt: new Date(0) }).where(eq(aiLocalRequests.userId, a.user.id));
    }
    expect((await claim(a.user.id)).work).toBeNull();
    await expect(asked).rejects.toThrow(/stopped several times/);
  });

  it('counts a piece that arrives twice once, and ignores a computer whose turn is over', async () => {
    const a = await makeTeacher({ features: ['scheduling'] });
    await connectLocalAi(a.user.id, LOCAL);
    const asked = askObject(a.user.id);
    await expect.poll(() => waitingLocalWork(a.user.id)).toBe(1);
    const first = (await claim(a.user.id)).work;
    await getDb().update(aiLocalRequests).set({ heartbeatAt: new Date(0) }).where(eq(aiLocalRequests.userId, a.user.id));
    const second = (await claim(a.user.id)).work;
    if (!first || !second) throw new Error('no work');
    expect(await answerLocalWork(a.user.id, first.id, { turn: first.turn, add: 'old', done: true })).toEqual({ wanted: false });
    const answer = sse('{"n":8}');
    await getDb().update(aiConnections).set({ lastSeenAt: new Date(0) }).where(eq(aiConnections.userId, a.user.id));
    for (let i = 0; i < 2; i++)
      await answerLocalWork(a.user.id, second.id, { turn: second.turn, at: 0, add: answer.slice(0, 30) });
    const [seen] = await getDb().select().from(aiConnections).where(eq(aiConnections.userId, a.user.id));
    expect(seen?.lastSeenAt?.getTime()).toBeGreaterThan(Date.now() - 60_000); // answering counts as being there
    await answerLocalWork(a.user.id, second.id, { turn: second.turn, at: 30, add: answer.slice(30), done: true });
    expect((await asked).object).toEqual({ n: 8 });
  });

  it('asks again after answers it could not use, and counts each answer once', async () => {
    const a = await makeTeacher({ features: ['scheduling'] });
    await connectLocalAi(a.user.id, LOCAL);
    const job = defineJob({
      name: 'test.bad-answer',
      schema: z.object({}),
      maxAttempts: 2,
      backoff: { baseMs: 0, maxMs: 0 },
      handler: async (_p, ctx) => (await askObject(ctx.teacherId ?? '')).object.n,
    });
    const registry = createJobRegistry([job]);
    const { id } = await enqueue(job, {}, { teacherId: a.user.id });
    await drainJobs(registry);
    for (const text of ['{"x":1}', '{"x":2}', '{"n":9}']) {
      const { work } = await claim(a.user.id);
      if (!work) throw new Error(`nothing asked before ${text}`);
      await answerLocalWork(a.user.id, work.id, { turn: work.turn, add: sse(text), done: true });
      await getDb().update(jobs).set({ runAt: new Date(0) }).where(eq(jobs.id, id));
      await drainJobs(registry);
      await getDb().update(jobs).set({ runAt: new Date(0) }).where(eq(jobs.id, id));
      await drainJobs(registry);
    }
    expect((await getDb().select().from(jobs).where(eq(jobs.id, id)))[0]).toMatchObject({ status: 'succeeded', result: 9 });
    expect(await getDb().select().from(aiUsage).where(eq(aiUsage.teacherId, a.user.id))).toHaveLength(3);
  });

  it('a download that ends late does not replace a cloud AI set up since', async () => {
    const a = await makeTeacher({ features: ['scheduling'] });
    cloud(200, completion('OK'));
    await connectCloudAi(a.user.id, { provider: 'openai', model: 'gpt-6-luna', apiKey: 'o' });
    expect(await connectLocalAi(a.user.id, { ...LOCAL, chosenAgoSec: 600 })).toBe(false);
    expect((await listAiConnections(a.user.id)).find((c) => c.active)?.provider).toBe('openai');
    expect(await connectLocalAi(a.user.id, { ...LOCAL, chosenAgoSec: 0 })).toBe(true);
  });

  it('keeps the AI features a teacher unticked when AI is switched off and on', async () => {
    const a = await makeTeacher({ features: ['scheduling'] });
    await connectLocalAi(a.user.id, LOCAL);
    await saveFeatureSelection({ userId: a.user.id, orgId: a.orgId }, ['scheduling', 'recording', 'summaries']);
    await pauseOwnAi(a.user.id);
    await switchTo(a.user.id, 'local');
    expect(await aiOn(a.user.id, a.orgId)).toBe(1);
  });

  it('switching to a cloud AI hands waiting jobs over to it', async () => {
    const a = await makeTeacher({ features: ['scheduling'] });
    await connectLocalAi(a.user.id, LOCAL);
    const job = defineJob({
      name: 'test.handover',
      schema: z.object({}),
      handler: async (_p, ctx) => (await askObject(ctx.teacherId ?? '')).object.n,
    });
    const registry = createJobRegistry([job]);
    const { id } = await enqueue(job, {}, { teacherId: a.user.id });
    await drainJobs(registry);
    cloud(200, completion('{"n":9}'));
    await connectCloudAi(a.user.id, { provider: 'openai', model: 'gpt-6-luna', apiKey: 'o' });
    await drainJobs(registry);
    expect((await getDb().select().from(jobs).where(eq(jobs.id, id)))[0]).toMatchObject({ status: 'succeeded', result: 9 });
  });
});
