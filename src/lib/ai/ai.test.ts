import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { aiUsage } from '@/db/schema';
import { getDb } from '@/lib/db';
import { createTestDb, type TestDb } from '@/lib/db/test-db';
import { clearAiFixtures, getFakeAiRequests, registerAiFixture, sampleFromSchema } from './fake';
import {
  extractJson,
  generateObject,
  generateText,
  parseToolArguments,
  setAiProviderForTests,
  streamText,
  toSSE,
  type AiCaller,
  type AiStreamEvent,
} from './gateway';
import { createOpenRouterProvider, sseData, toOpenRouterBody } from './openrouter';
import { DEFAULT_AI_TIERS, effectiveTier, mergeTiers } from './tiers';

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
});
afterAll(async () => {
  await t.close();
});
afterEach(() => {
  clearAiFixtures();
  setAiProviderForTests(null);
});

const standard = DEFAULT_AI_TIERS[1]!;
const caller: AiCaller = { userId: null, orgId: null, teacherId: null, aiTier: standard };

describe('tiers', () => {
  it('caps the chosen tier by the workspace maximum', () => {
    expect(effectiveTier(DEFAULT_AI_TIERS, 'premium', null).key).toBe('premium');
    expect(effectiveTier(DEFAULT_AI_TIERS, 'premium', 'standard').key).toBe('standard');
    expect(effectiveTier(DEFAULT_AI_TIERS, 'nonsense', null).key).toBe('standard');
    expect(effectiveTier(DEFAULT_AI_TIERS, 'economy', 'standard').key).toBe('economy');
  });

  it('merges admin overrides, new tiers and deactivations', () => {
    const merged = mergeTiers(DEFAULT_AI_TIERS, [
      {
        key: 'standard',
        label: 'Std',
        description: null,
        rank: 2,
        chatModel: 'x/chat',
        generateModel: 'x/gen',
        longContextModel: 'x/long',
        active: true,
      },
      {
        key: 'ultra',
        label: 'Ultra',
        description: 'New',
        rank: 4,
        chatModel: 'u',
        generateModel: 'u',
        longContextModel: 'u',
        active: true,
      },
      {
        key: 'economy',
        label: 'E',
        description: null,
        rank: 1,
        chatModel: 'e',
        generateModel: 'e',
        longContextModel: 'e',
        active: false,
      },
    ]);
    expect(merged.map((m) => m.key)).toEqual(['standard', 'premium', 'ultra']);
    expect(merged[0]?.models.generate).toBe('x/gen');
  });
});

describe('fake provider via the gateway', () => {
  it('returns fixtures by task and meters usage', async () => {
    registerAiFixture('summaries.tldr', { text: 'A short summary.' });
    const r = await generateText({
      feature: 'summaries',
      task: 'summaries.tldr',
      caller: { ...caller, userId: null },
      prompt: 'Summarise',
    });
    expect(r.text).toBe('A short summary.');
    expect(r.model).toBe(`fake/${standard.models.generate}`);
    const rows = await getDb().select().from(aiUsage);
    expect(rows.at(-1)).toMatchObject({
      feature: 'summaries',
      task: 'summaries.tldr',
      tier: 'standard',
      status: 'ok',
      provider: 'fake',
    });
    expect(rows.at(-1)?.totalTokens).toBeGreaterThan(0);
  });

  it('uses the task kind to choose the model', async () => {
    await generateText({ feature: 'assistant', task: 'assistant.chat', kind: 'chat', caller, prompt: 'hi' });
    expect(getFakeAiRequests().at(-1)?.model).toBe(standard.models.chat);
  });

  it('generates schema-shaped objects without a fixture', async () => {
    const schema = z.object({
      title: z.string(),
      points: z.array(z.string()),
      level: z.enum(['easy', 'hard']),
    });
    const r = await generateObject({
      feature: 'ai_content',
      task: 'ai_content.notes',
      caller,
      prompt: 'x',
      schema,
    });
    expect(r.object.level).toBe('easy');
    expect(r.object.points).toHaveLength(2);
    expect(r.repaired).toBe(false);
  });

  it('repairs invalid structured output once', async () => {
    registerAiFixture('quizzes.generate', [
      { text: 'Sure! Here you go: not json' },
      { object: { count: 3 } },
    ]);
    const r = await generateObject({
      feature: 'quizzes',
      task: 'quizzes.generate',
      caller,
      prompt: 'x',
      schema: z.object({ count: z.number() }),
    });
    expect(r).toMatchObject({ object: { count: 3 }, repaired: true });
    const repairPrompt = getFakeAiRequests().at(-1)?.messages.at(-1);
    expect(repairPrompt?.content).toMatch(/did not match the required JSON schema/);
  });

  it('fails with EXTERNAL_SERVICE when the repair is also invalid', async () => {
    registerAiFixture('quizzes.bad', { object: { count: 'three' } });
    await expect(
      generateObject({
        feature: 'quizzes',
        task: 'quizzes.bad',
        caller,
        prompt: 'x',
        schema: z.object({ count: z.number() }),
      }),
    ).rejects.toMatchObject({ code: 'EXTERNAL_SERVICE', provider: 'openrouter' });
  });

  it('streams text and assembled tool calls, then SSE-encodes them', async () => {
    registerAiFixture('assistant.chat', {
      text: 'Let me check.',
      toolCalls: [{ name: 'list_classes', arguments: { day: 'today' } }],
    });
    const s = streamText({
      feature: 'assistant',
      task: 'assistant.chat',
      kind: 'chat',
      caller,
      prompt: 'What is today?',
      tools: [
        { name: 'list_classes', description: 'List classes', parameters: z.object({ day: z.string() }) },
      ],
    });
    const events: AiStreamEvent[] = [];
    const reader = s.events.getReader();
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      events.push(value);
    }
    const final = await s.final;
    expect(final.text).toBe('Let me check.');
    expect(final.toolCalls).toEqual([
      { id: 'call_fake_0', name: 'list_classes', arguments: '{"day":"today"}' },
    ]);
    expect(events.map((e) => e.type)).toEqual(['text', 'text', 'text', 'tool_call', 'done']);
    const tool = { name: 'list_classes', description: '', parameters: z.object({ day: z.string() }) };
    expect(parseToolArguments(tool, final.toolCalls[0]!)).toEqual({ day: 'today' });

    const sse = toSSE(
      new ReadableStream<AiStreamEvent>({
        start: (c) => (c.enqueue({ type: 'text', delta: 'hi' }), c.close()),
      }),
    );
    const text = await new Response(sse).text();
    expect(text).toBe('event: text\ndata: {"type":"text","delta":"hi"}\n\n');
  });

  it('samples JSON schemas deterministically', () => {
    expect(
      sampleFromSchema({
        type: 'object',
        properties: { n: { type: 'integer', minimum: 3 }, ok: { type: 'boolean' } },
      }),
    ).toEqual({ n: 3, ok: true });
  });
});

describe('OpenRouter request mapping (stubbed fetch)', () => {
  const okBody = {
    id: 'gen-1',
    model: 'anthropic/claude-sonnet-5.5',
    choices: [{ finish_reason: 'stop', message: { content: '{"a":1}' } }],
    usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15, cost: 0.000123 },
  };

  it('maps messages, response format and tools to the wire format', () => {
    const body = toOpenRouterBody(
      {
        task: 't',
        model: 'm',
        messages: [
          { role: 'system', content: 's' },
          { role: 'assistant', content: '', toolCalls: [{ id: 'c1', name: 'f', arguments: '{}' }] },
          { role: 'tool', content: 'r', toolCallId: 'c1' },
        ],
        maxTokens: 100,
        responseFormat: { name: 'n', schema: { type: 'object' }, strict: true },
        tools: [{ name: 'f', description: 'd', parameters: { type: 'object' } }],
        toolChoice: { name: 'f' },
      },
      false,
    );
    expect(body).toMatchObject({
      model: 'm',
      stream: false,
      max_tokens: 100,
      response_format: {
        type: 'json_schema',
        json_schema: { name: 'n', strict: true, schema: { type: 'object' } },
      },
      tools: [
        { type: 'function', function: { name: 'f', description: 'd', parameters: { type: 'object' } } },
      ],
      tool_choice: { type: 'function', function: { name: 'f' } },
    });
    expect((body.messages as unknown[])[1]).toEqual({
      role: 'assistant',
      content: '',
      tool_calls: [{ id: 'c1', type: 'function', function: { name: 'f', arguments: '{}' } }],
    });
    expect((body.messages as unknown[])[2]).toEqual({ role: 'tool', content: 'r', tool_call_id: 'c1' });
  });

  it('sends auth headers, retries 429/5xx, and records cost', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('{"error":{"message":"busy"}}', { status: 503 }))
      .mockResolvedValueOnce(new Response('', { status: 429, headers: { 'retry-after': '0' } }))
      .mockResolvedValueOnce(Response.json(okBody));
    setAiProviderForTests(
      createOpenRouterProvider({
        apiKey: 'sk-or-test',
        baseUrl: 'https://openrouter.test/api/v1',
        timeoutMs: 1000,
        maxRetries: 2,
        appUrl: 'https://app.test',
        fetch: fetchMock,
        sleep: async () => undefined,
      }),
    );
    const r = await generateObject({
      feature: 'summaries',
      task: 'summaries.x',
      caller,
      prompt: 'p',
      schema: z.object({ a: z.number() }),
    });
    expect(r.object).toEqual({ a: 1 });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('https://openrouter.test/api/v1/chat/completions');
    const headers = new Headers(init?.headers);
    expect(headers.get('authorization')).toBe('Bearer sk-or-test');
    expect(headers.get('http-referer')).toBe('https://app.test');
    const rows = await getDb().select().from(aiUsage);
    expect(rows.at(-1)).toMatchObject({
      provider: 'openrouter',
      promptTokens: 10,
      totalTokens: 15,
      costMicroUsd: 123,
    });
  });

  it('does not retry 4xx and maps 402 to a clear error', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response('{"error":{"message":"no credits"}}', { status: 402 }));
    setAiProviderForTests(
      createOpenRouterProvider({
        apiKey: 'k',
        baseUrl: 'https://o.test',
        timeoutMs: 1000,
        maxRetries: 3,
        appUrl: 'https://a',
        fetch: fetchMock,
        sleep: async () => undefined,
      }),
    );
    await expect(
      generateText({ feature: 'summaries', task: 's', caller, prompt: 'p' }),
    ).rejects.toMatchObject({
      code: 'EXTERNAL_SERVICE',
      retryable: false,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const rows = await getDb().select().from(aiUsage);
    expect(rows.at(-1)).toMatchObject({ status: 'error', errorCode: 'EXTERNAL_SERVICE' });
  });

  it('parses SSE streams including the usage chunk', async () => {
    const frames = [
      ': OPENROUTER PROCESSING',
      'data: {"id":"g","model":"m","choices":[{"delta":{"content":"Hel"}}]}',
      'data: {"id":"g","choices":[{"delta":{"content":"lo"},"finish_reason":"stop"}]}',
      'data: {"id":"g","choices":[],"usage":{"prompt_tokens":3,"completion_tokens":2,"total_tokens":5,"cost":0.00001}}',
      'data: [DONE]',
    ].join('\n\n');
    const body = new Response(frames + '\n\n').body!;
    const datas: string[] = [];
    for await (const d of sseData(body)) datas.push(d);
    expect(datas.at(-1)).toBe('[DONE]');

    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(frames + '\n\n'));
    setAiProviderForTests(
      createOpenRouterProvider({
        apiKey: 'k',
        baseUrl: 'https://o.test',
        timeoutMs: 1000,
        maxRetries: 0,
        appUrl: 'https://a',
        fetch: fetchMock,
      }),
    );
    const s = streamText({ feature: 'assistant', task: 'assistant.chat', caller, prompt: 'hi' });
    const final = await s.final;
    expect(final).toMatchObject({
      text: 'Hello',
      finishReason: 'stop',
      usage: { totalTokens: 5, costUsd: 0.00001 },
    });
  });

  it('extracts JSON from fenced or chatty replies', () => {
    expect(extractJson('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(extractJson('Here: {"a":[1,2]} thanks')).toEqual({ a: [1, 2] });
    expect(() => extractJson('nothing here')).toThrow();
  });
});

describe('pre-call guard', () => {
  it('blocks the call before the provider is contacted', async () => {
    const { setAiPreCallGuard, generateText, getFakeAiRequests, aiCallerForPlatform } = await import('@/lib/ai');
    const { limitReached } = await import('@/lib/errors');
    const before = getFakeAiRequests().length;
    setAiPreCallGuard(async () => {
      throw limitReached('budget used');
    });
    try {
      await expect(
        generateText({ feature: 'platform', task: 'platform.guard_test', caller: await aiCallerForPlatform(), prompt: 'hi' }),
      ).rejects.toMatchObject({ code: 'LIMIT_REACHED' });
      expect(getFakeAiRequests().length).toBe(before);
    } finally {
      setAiPreCallGuard(null);
    }
  });
});

describe('toolSpec', () => {
  it('describes inputs with transforms, defaults and dates without throwing', async () => {
    const { toolSpec } = await import('@/lib/ai');
    const spec = toolSpec({
      name: 'make_thing',
      description: 'test',
      parameters: z.object({
        title: z.string().trim().transform((s) => s.toUpperCase()),
        dueAt: z.coerce.date(),
        when: z.date().optional(),
        count: z.number().int().default(3),
      }),
    } as never);
    expect(spec.parameters).toMatchObject({ type: 'object' });
    const props = (spec.parameters as { properties: Record<string, { type?: string; format?: string }> }).properties;
    expect(props.title?.type).toBe('string');
    expect(props.when).toMatchObject({ type: 'string', format: 'date-time' });
  });
});

describe('aborted streams (review #20)', () => {
  it('are metered with estimated tokens and a cost from the model\'s recent price', async () => {
    const model = 'test/priced-model';
    // Price history: 1000 tokens cost 2000 micro-USD → 2 micro-USD a token.
    await getDb().insert(aiUsage).values({
      userId: null,
      orgId: null,
      teacherId: null,
      feature: 'assistant',
      task: 'assistant.chat',
      taskKind: 'chat',
      tier: standard.key,
      model,
      provider: 'fake',
      promptTokens: 800,
      completionTokens: 200,
      totalTokens: 1000,
      costMicroUsd: 2000,
      latencyMs: 10,
      status: 'ok',
    });
    registerAiFixture('assistant.abort_me', { text: 'one two three four five six seven eight nine ten' });
    const controller = new AbortController();
    const s = streamText({ feature: 'assistant', task: 'assistant.abort_me', kind: 'chat', caller, prompt: 'Count', model, signal: controller.signal });
    const reader = s.events.getReader();
    const first = await reader.read();
    expect(first.value).toMatchObject({ type: 'text' });
    controller.abort(new Error('user stopped'));
    for (;;) {
      const { done } = await reader.read();
      if (done) break;
    }
    await expect(s.final).rejects.toBeDefined();
    const rows = await getDb().select().from(aiUsage);
    const row = rows.find((r) => r.task === 'assistant.abort_me');
    expect(row).toMatchObject({ status: 'error' });
    expect(row!.totalTokens).toBeGreaterThan(0);
    expect(row!.costMicroUsd).toBe(row!.totalTokens * 2);
  });
});
