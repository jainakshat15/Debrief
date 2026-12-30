import { describe, expect, it } from 'vitest';
import { createAnthropicProvider, toAnthropicBody } from './anthropic';
import { cloudProvider, CLOUD_PROVIDER_KEYS, type CloudProviderKey } from './cloud';
import { createOpenRouterProvider, ownKeyError, toOpenRouterBody } from './openrouter';
import { dropNulls, portableSchema } from './portable-schema';
import type { ProviderRequest, ProviderStreamChunk } from './types';

const schema = {
  $schema: 'http://json-schema.org/draft-07/schema#',
  type: 'object',
  properties: {
    title: { type: 'string', minLength: 1, maxLength: 80 },
    level: { type: 'string', enum: ['easy', 'hard'] },
    items: {
      type: 'array',
      maxItems: 5,
      items: { type: 'object', properties: { n: { type: 'number', minimum: 0 }, hint: { type: 'string' } }, required: ['n'] },
    },
  },
  required: ['title', 'items'],
};
const req: ProviderRequest = {
  task: 't',
  model: 'm',
  messages: [
    { role: 'system', content: 'Be brief.' },
    { role: 'user', content: 'Hi' },
  ],
  temperature: 0.4,
  maxTokens: 1000,
  responseFormat: { name: 'x', schema, strict: false },
};
const body = (key: CloudProviderKey, r = req, stream = false) => toOpenRouterBody(r, stream, cloudProvider(key).dialect);

describe('portable schema', () => {
  it('lists every key, allows null for the ones that may be missing, and drops limits', () => {
    expect(portableSchema(schema)).toEqual({
      type: 'object',
      properties: {
        title: { type: 'string' },
        level: { anyOf: [{ type: 'string', enum: ['easy', 'hard'] }, { type: 'null' }] },
        items: {
          type: 'array',
          items: {
            type: 'object',
            properties: { n: { type: 'number' }, hint: { type: ['string', 'null'] } },
            required: ['n', 'hint'],
            additionalProperties: false,
          },
        },
      },
      required: ['title', 'level', 'items'],
      additionalProperties: false,
    });
    expect(dropNulls({ a: null, b: [{ c: null, d: 1 }], e: 0 })).toEqual({ b: [{ d: 1 }], e: 0 });
  });
});

describe('what each company is sent', () => {
  it('has complete details for every company', () => {
    for (const key of CLOUD_PROVIDER_KEYS) {
      const p = cloudProvider(key);
      expect(p.baseUrl, key).toMatch(/^https:\/\//);
      expect(p.keyUrl, key).toMatch(/^https:\/\//);
      expect(p.models.length, key).toBeGreaterThan(0);
      expect(p.summary.length, key).toBeLessThan(120);
    }
  });

  it('OpenAI: thinking off, the new length field, usage on streams', () => {
    const b = body('openai', req, true);
    expect(b).toMatchObject({
      reasoning_effort: 'none',
      max_completion_tokens: 1000,
      temperature: 0.4,
      stream_options: { include_usage: true },
      response_format: { type: 'json_schema', json_schema: { strict: true } },
    });
    expect(b).not.toHaveProperty('max_tokens');
  });

  it('Gemini: no temperature, room for thinking, and signatures on tool calls', () => {
    const b = body('gemini', {
      ...req,
      messages: [
        { role: 'user', content: 'Hi' },
        {
          role: 'assistant',
          content: '',
          toolCalls: [
            { id: 'a', name: 'f', arguments: '{}', extra: { extra_content: { google: { thought_signature: 'sig' } } } },
            { id: 'b', name: 'f', arguments: '{}' },
          ],
        },
      ],
    });
    expect(b).not.toHaveProperty('temperature');
    expect(b.max_tokens).toBe(5000);
    const calls = (b.messages as { tool_calls?: { extra_content: { google: { thought_signature: string } } }[] }[])[1]
      ?.tool_calls;
    expect(calls?.map((c) => c.extra_content.google.thought_signature)).toEqual([
      'sig',
      'skip_thought_signature_validator',
    ]);
  });

  it('DeepSeek: plain JSON with the shape in the instructions', () => {
    const b = body('deepseek');
    expect(b.response_format).toEqual({ type: 'json_object' });
    expect((b.messages as { content: string }[])[0]?.content).toMatch(/^Be brief\.[\s\S]*JSON schema[\s\S]*"title"/);
  });

  it('Sarvam: never asks for more than its smallest plan allows, and only JSON turns thinking off', () => {
    expect(body('sarvam', { ...req, maxTokens: 9000 })).toMatchObject({ max_tokens: 4096, reasoning_effort: null });
    expect(body('sarvam', { ...req, responseFormat: undefined })).not.toHaveProperty('reasoning_effort');
  });

  it('OpenRouter as the platform uses it has not changed', () => {
    const b = toOpenRouterBody(req, false);
    expect(b).toMatchObject({ max_tokens: 1000, response_format: { json_schema: { schema } } });
    expect(b).not.toHaveProperty('provider');
  });
});

describe('a key that does not work', () => {
  const own = { key: 'openai', name: 'OpenAI' };
  it.each([
    [401, 'bad', /didn’t accept your key/, false],
    [400, 'Incorrect API key provided', /didn’t accept your key/, false],
    [429, 'You exceeded your current quota', /no credit/, false],
    [402, '', /no credit/, false],
    [404, 'no such model', /doesn’t offer this model/, false],
    [429, 'Too many requests', /too much at once/, true],
    [503, '', /not responding/, true],
  ])('%i %s', (status, message, text, retryable) => {
    const e = ownKeyError(own, status, message);
    expect(e.message).toMatch(text);
    expect(e.retryable).toBe(retryable);
  });

  it('reads the error shapes of Gemini and others', async () => {
    const answers = ['[{"error":{"message":"API key not valid"}}]', '{"detail":"Unauthorized"}'];
    for (const text of answers) {
      const p = createOpenRouterProvider({
        apiKey: 'k',
        baseUrl: 'https://x.test',
        timeoutMs: 1000,
        maxRetries: 0,
        appUrl: 'https://debrief.test',
        own: { ...own, dialect: { api: 'chat' } },
        fetch: async (_url, init) => {
          expect(JSON.stringify(init?.headers)).not.toContain('debrief.test'); // only OpenRouter is told who we are
          return new Response(text, { status: text.startsWith('[') ? 400 : 401 });
        },
      });
      await expect(p.chat(req)).rejects.toThrow(/didn’t accept your key/);
    }
  });
});

describe('Claude', () => {
  const dialect = cloudProvider('anthropic').dialect;
  const provider = (text: string) =>
    createAnthropicProvider({
      apiKey: 'k',
      baseUrl: 'https://x.test',
      timeoutMs: 1000,
      maxRetries: 0,
      own: { key: 'anthropic', name: 'Anthropic', dialect },
      fetch: async () => new Response(text),
    });

  it('keeps sides alternating and moves files and tools to its own format', () => {
    const b = toAnthropicBody(
      {
        ...req,
        messages: [
          { role: 'system', content: 'S' },
          {
            role: 'user',
            content: [
              { type: 'text', text: 'Read' },
              { type: 'file', filename: 'a.pdf', data: 'data:application/pdf;base64,QUJD' },
              { type: 'image', url: 'https://x.test/a.png' },
            ],
          },
          {
            role: 'assistant',
            content: '',
            toolCalls: [
              { id: '1', name: 'f', arguments: '{"a":1}' },
              { id: '2', name: 'f', arguments: '' },
            ],
          },
          { role: 'tool', toolCallId: '1', content: 'r1' },
          { role: 'tool', toolCallId: '2', content: 'r2' },
          { role: 'system', content: 'note' },
        ],
      },
      false,
      dialect,
    );
    expect(b.system).toBe('S');
    expect(b).not.toHaveProperty('temperature');
    expect(b.max_tokens).toBe(5000);
    expect(b.messages).toEqual([
      {
        role: 'user',
        content: [
          { type: 'text', text: 'Read' },
          { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: 'QUJD' } },
          { type: 'image', source: { type: 'url', url: 'https://x.test/a.png' } },
        ],
      },
      {
        role: 'assistant',
        content: [
          { type: 'tool_use', id: '1', name: 'f', input: { a: 1 } },
          { type: 'tool_use', id: '2', name: 'f', input: {} },
        ],
      },
      {
        role: 'user',
        content: [
          { type: 'tool_result', tool_use_id: '1', content: 'r1' },
          { type: 'tool_result', tool_use_id: '2', content: 'r2' },
          { type: 'text', text: 'note' },
        ],
      },
    ]);
  });

  it('reads answers, leaving thoughts out', async () => {
    const res = await provider(
      JSON.stringify({
        id: 'msg',
        model: 'claude-haiku-5-5',
        stop_reason: 'tool_use',
        usage: { input_tokens: 5, output_tokens: 7 },
        content: [
          { type: 'thinking', thinking: 'hm' },
          { type: 'text', text: 'Hello' },
          { type: 'tool_use', id: 't', name: 'f', input: { a: 1 } },
        ],
      }),
    ).chat(req);
    expect(res).toMatchObject({
      text: 'Hello',
      finishReason: 'tool_calls',
      toolCalls: [{ id: 't', name: 'f', arguments: '{"a":1}' }],
      usage: { totalTokens: 12 },
    });
  });

  it('reads streams', async () => {
    const events = [
      { type: 'message_start', message: { id: 'm', model: 'claude', usage: { input_tokens: 3, output_tokens: 1 } } },
      { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Hi' } },
      { type: 'content_block_start', index: 1, content_block: { type: 'tool_use', id: 't', name: 'f', input: {} } },
      { type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: '{"a"' } },
      { type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: ':1}' } },
      { type: 'message_delta', delta: { stop_reason: 'tool_use' }, usage: { output_tokens: 9 } },
      { type: 'message_stop' },
    ];
    const chunks: ProviderStreamChunk[] = [];
    const text = events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join('');
    for await (const c of provider(text).stream(req)) chunks.push(c);
    expect(chunks[0]).toEqual({ type: 'text', delta: 'Hi' });
    expect(chunks.filter((c) => c.type === 'tool_call').map((c) => c.argumentsDelta).join('')).toBe('{"a":1}');
    expect(chunks.at(-1)).toMatchObject({ type: 'done', finishReason: 'tool_calls', usage: { promptTokens: 3, completionTokens: 9 } });
  });
});
