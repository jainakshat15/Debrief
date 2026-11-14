import { contentText } from './content';
import type {
  AiMessage,
  AiProvider,
  AiToolCall,
  JsonSchema,
  ProviderRequest,
  ProviderResponse,
  ProviderStreamChunk,
} from './types';

/**
 * Deterministic fake provider (`AI_PROVIDER=fake`, the default in dev and tests). Never touches the network.
 *
 * Responses come from fixtures keyed by task name (`registerAiFixture('summaries.class_summary', …)`). Without a
 * fixture: structured requests get a value generated from the JSON schema; text requests get "[fake:<task>] …".
 */
export interface FakeResponse {
  /** Text, or for structured requests the object (serialised as JSON). */
  text?: string;
  object?: unknown;
  toolCalls?: { name: string; arguments: unknown }[];
}

export type FakeFixture = FakeResponse | ((req: ProviderRequest, callIndex: number) => FakeResponse);

interface FixtureState {
  fixture: FakeFixture | FakeResponse[];
  calls: number;
}

const fixtures = new Map<string, FixtureState>();
/** Every request the fake received (tests can assert on prompts, models, schemas). */
const requestLog: ProviderRequest[] = [];

export function registerAiFixture(task: string, fixture: FakeFixture | FakeResponse[]): void {
  fixtures.set(task, { fixture, calls: 0 });
}

export function clearAiFixtures(): void {
  fixtures.clear();
  requestLog.length = 0;
}

export function getFakeAiRequests(): readonly ProviderRequest[] {
  return requestLog;
}

function resolveFixture(req: ProviderRequest): FakeResponse | null {
  const state = fixtures.get(req.task);
  if (!state) return null;
  const i = state.calls++;
  const f = state.fixture;
  if (Array.isArray(f)) return f[Math.min(i, f.length - 1)] ?? null;
  return typeof f === 'function' ? f(req, i) : f;
}

/** Builds a deterministic sample value for a JSON schema (handles the subset zod emits). */
export function sampleFromSchema(schema: JsonSchema, depth = 0, key = 'value'): unknown {
  if (depth > 8) return null;
  const s = schema as {
    type?: string | string[];
    enum?: unknown[];
    const?: unknown;
    anyOf?: JsonSchema[];
    oneOf?: JsonSchema[];
    properties?: Record<string, JsonSchema>;
    required?: string[];
    items?: JsonSchema;
    minItems?: number;
    minimum?: number;
    format?: string;
    default?: unknown;
  };
  if (s.const !== undefined) return s.const;
  if (s.enum?.length) return s.enum[0];
  if (s.default !== undefined) return s.default;
  const alt = s.anyOf ?? s.oneOf;
  if (alt?.length) {
    const nonNull = alt.find((a) => (a as { type?: string }).type !== 'null') ?? alt[0];
    return nonNull ? sampleFromSchema(nonNull, depth + 1, key) : null;
  }
  const type = Array.isArray(s.type) ? (s.type.find((t) => t !== 'null') ?? 'null') : s.type;
  switch (type) {
    case 'object': {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(s.properties ?? {})) out[k] = sampleFromSchema(v, depth + 1, k);
      return out;
    }
    case 'array': {
      const n = Math.max(s.minItems ?? 0, 2);
      return Array.from({ length: n }, (_, i) =>
        sampleFromSchema(s.items ?? {}, depth + 1, `${key} ${i + 1}`),
      );
    }
    case 'string':
      if (s.format === 'date-time') return '2026-01-01T00:00:00.000Z';
      if (s.format === 'email') return 'sample@example.com';
      if (s.format === 'uri' || s.format === 'url') return 'https://example.com';
      return `Sample ${key}`;
    case 'integer':
      return Math.max(1, Math.ceil(s.minimum ?? 1));
    case 'number':
      return Math.max(1, s.minimum ?? 1);
    case 'boolean':
      return true;
    case 'null':
      return null;
    default:
      return null;
  }
}

/** Rough prompt size: text length, plus a fixed 1000 characters per image or PDF part. */
function messageChars(m: AiMessage): number {
  if (typeof m.content === 'string') return m.content.length;
  return m.content.reduce((n, p) => n + (p.type === 'text' ? p.text.length : 1000), 0);
}

function lastUserText(req: ProviderRequest): string {
  for (let i = req.messages.length - 1; i >= 0; i--) {
    const m = req.messages[i];
    if (m?.role === 'user') return contentText(m.content);
  }
  return '';
}

function respond(req: ProviderRequest): ProviderResponse {
  requestLog.push(req);
  const fixture = resolveFixture(req);
  let text: string;
  let toolCalls: AiToolCall[] = [];
  if (fixture?.toolCalls?.length) {
    toolCalls = fixture.toolCalls.map((c, i) => ({
      id: `call_fake_${i}`,
      name: c.name,
      arguments: JSON.stringify(c.arguments ?? {}),
    }));
    text = fixture.text ?? '';
  } else if (fixture?.object !== undefined) {
    text = JSON.stringify(fixture.object);
  } else if (fixture?.text !== undefined) {
    text = fixture.text;
  } else if (req.responseFormat) {
    text = JSON.stringify(sampleFromSchema(req.responseFormat.schema));
  } else {
    text = `[fake:${req.task}] ${lastUserText(req).slice(0, 200)}`.trim();
  }
  const promptChars = req.messages.reduce((n, m) => n + messageChars(m), 0);
  const promptTokens = Math.ceil(promptChars / 4);
  const completionTokens = Math.ceil(text.length / 4);
  return {
    text,
    toolCalls,
    finishReason: toolCalls.length ? 'tool_calls' : 'stop',
    usage: { promptTokens, completionTokens, totalTokens: promptTokens + completionTokens, costUsd: 0 },
    model: `fake/${req.model}`,
    generationId: `gen_fake_${requestLog.length}`,
  };
}

export function createFakeProvider(): AiProvider {
  return {
    name: 'fake',
    async chat(req) {
      if (req.signal?.aborted) throw req.signal.reason;
      return respond(req);
    },
    async *stream(req): AsyncIterable<ProviderStreamChunk> {
      const res = respond(req);
      const words = res.text.split(/(?<=\s)/);
      for (const w of words) {
        if (req.signal?.aborted) throw req.signal.reason;
        yield { type: 'text', delta: w };
      }
      for (const [index, c] of res.toolCalls.entries()) {
        yield { type: 'tool_call', index, id: c.id, name: c.name, argumentsDelta: c.arguments };
      }
      yield {
        type: 'done',
        finishReason: res.finishReason,
        usage: res.usage,
        model: res.model,
        generationId: res.generationId,
      };
    },
  };
}
