import 'server-only';
import { external, isAppError } from '@/lib/errors';
import type { Dialect } from './cloud';
import { errorMessage, ownKeyError, safeJson, sseData } from './openrouter';
import { portableSchema } from './portable-schema';
import type {
  AiMessage,
  AiProvider,
  AiUserContent,
  FinishReason,
  ProviderRequest,
  ProviderResponse,
  ProviderStreamChunk,
  ProviderUsage,
} from './types';

/** Anthropic's Messages API (their chat-format endpoint can't read PDFs and ignores several settings). */
export interface AnthropicOptions {
  apiKey: string;
  baseUrl: string;
  timeoutMs: number;
  maxRetries: number;
  own: { key: string; name: string; dialect: Dialect };
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
}

type Block = Record<string, unknown>;
interface Usage {
  input_tokens?: number;
  output_tokens?: number;
  cache_read_input_tokens?: number;
  cache_creation_input_tokens?: number;
}

const FINISH: Record<string, FinishReason> = {
  end_turn: 'stop',
  stop_sequence: 'stop',
  max_tokens: 'length',
  tool_use: 'tool_calls',
  refusal: 'content_filter',
};

function dataUrl(url: string): { media_type: string; data: string } | null {
  const m = /^data:([^;,]+);base64,(.+)$/s.exec(url);
  return m?.[1] && m[2] ? { media_type: m[1], data: m[2] } : null;
}

function userBlocks(content: AiUserContent): Block[] {
  if (typeof content === 'string') return [{ type: 'text', text: content }];
  return content.map((part): Block => {
    if (part.type === 'text') return { type: 'text', text: part.text };
    const data = dataUrl(part.type === 'image' ? part.url : part.data);
    const source = data ? { type: 'base64', ...data } : { type: 'url', url: part.type === 'image' ? part.url : part.data };
    return { type: part.type === 'image' ? 'image' : 'document', source };
  });
}

/** System text goes on its own, and messages must alternate: neighbours of the same side are joined. */
function toMessages(messages: readonly AiMessage[]) {
  const system: string[] = [];
  const out: { role: 'user' | 'assistant'; content: Block[] }[] = [];
  const add = (role: 'user' | 'assistant', blocks: Block[]) => {
    const last = out.at(-1);
    if (last?.role === role) last.content.push(...blocks);
    else out.push({ role, content: blocks });
  };
  for (const m of messages) {
    if (m.role === 'system') {
      // Only the first one is the system prompt; later ones are notes from the app in the middle of a chat.
      if (out.length) add('user', [{ type: 'text', text: m.content }]);
      else system.push(m.content);
    } else if (m.role === 'user') add('user', userBlocks(m.content));
    else if (m.role === 'tool')
      add('user', [{ type: 'tool_result', tool_use_id: m.toolCallId, content: m.content }]);
    else {
      const blocks: Block[] = m.content.trim() ? [{ type: 'text', text: m.content }] : [];
      for (const c of m.toolCalls ?? [])
        blocks.push({ type: 'tool_use', id: c.id, name: c.name, input: safeJson(c.arguments || '{}') ?? {} });
      if (blocks.length) add('assistant', blocks);
    }
  }
  return { system: system.join('\n\n'), messages: out };
}

/** Exported for tests. */
export function toAnthropicBody(req: ProviderRequest, stream: boolean, dialect: Dialect): Record<string, unknown> {
  const { system, messages } = toMessages(req.messages);
  return {
    model: req.model,
    max_tokens: (req.maxTokens ?? 12_000) + (dialect.spareTokens ?? 0),
    ...(system ? { system } : {}),
    messages,
    stream,
    output_config: {
      effort: 'low',
      ...(req.responseFormat
        ? { format: { type: 'json_schema', schema: portableSchema(req.responseFormat.schema) } }
        : {}),
    },
    ...(req.tools?.length
      ? {
          tools: req.tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.parameters })),
          tool_choice: { type: req.toolChoice === 'none' ? 'none' : 'auto' },
        }
      : {}),
  };
}

function usageOf(...parts: (Usage | undefined)[]): ProviderUsage {
  const u: Usage = Object.assign({}, ...parts);
  const promptTokens =
    (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0);
  const completionTokens = u.output_tokens ?? 0;
  return { promptTokens, completionTokens, totalTokens: promptTokens + completionTokens, costUsd: null };
}

export function createAnthropicProvider(opts: AnthropicOptions): AiProvider {
  const doFetch = opts.fetch ?? fetch;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const { own } = opts;

  async function post(body: Record<string, unknown>, signal: AbortSignal | undefined): Promise<Response> {
    for (let attempt = 0; ; attempt++) {
      const timeout = AbortSignal.timeout(opts.timeoutMs);
      let error: unknown;
      try {
        const res = await doFetch(`${opts.baseUrl}/messages`, {
          method: 'POST',
          headers: {
            'x-api-key': opts.apiKey,
            'anthropic-version': '2023-06-01',
            'content-type': 'application/json',
          },
          body: JSON.stringify(body),
          signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        });
        if (res.ok) return res;
        error = ownKeyError(own, res.status, errorMessage(await res.text().catch(() => '')));
      } catch (e) {
        if (signal?.aborted)
          throw external(own.key, e, { message: 'The AI request was cancelled.', retryable: false });
        error = external(own.key, e, { message: `${own.name} is not responding. Please try again shortly.` });
      }
      if (attempt >= opts.maxRetries || (isAppError(error) && !error.retryable)) throw error;
      await sleep(Math.min(1000 * 2 ** attempt, 8000));
    }
  }

  return {
    name: own.key,

    async chat(req): Promise<ProviderResponse> {
      const res = await post(toAnthropicBody(req, false, own.dialect), req.signal);
      const data = (await res.json().catch(() => null)) as {
        id?: string;
        model?: string;
        stop_reason?: string;
        usage?: Usage;
        content?: { type: string; text?: string; id?: string; name?: string; input?: unknown }[];
      } | null;
      if (!Array.isArray(data?.content))
        throw external(own.key, undefined, { message: `${own.name} returned an unexpected response.` });
      return {
        text: data.content.map((b) => (b.type === 'text' ? (b.text ?? '') : '')).join(''),
        toolCalls: data.content
          .filter((b) => b.type === 'tool_use')
          .map((b, i) => ({ id: b.id ?? `call_${i}`, name: b.name ?? '', arguments: JSON.stringify(b.input ?? {}) })),
        finishReason: FINISH[data.stop_reason ?? ''] ?? 'unknown',
        usage: usageOf(data.usage),
        model: data.model ?? req.model,
        generationId: data.id ?? null,
      };
    },

    async *stream(req): AsyncIterable<ProviderStreamChunk> {
      const res = await post(toAnthropicBody(req, true, own.dialect), req.signal);
      if (!res.body) throw external(own.key, undefined, { message: `${own.name} returned no answer.` });
      let start: { id?: string; model?: string; usage?: Usage } = {};
      let end: Usage | undefined;
      let finishReason: FinishReason = 'unknown';
      for await (const line of sseData(res.body)) {
        const e = safeJson(line) as {
          type?: string;
          index?: number;
          message?: typeof start;
          content_block?: { type?: string; id?: string; name?: string };
          delta?: { type?: string; text?: string; partial_json?: string; stop_reason?: string };
          usage?: Usage;
          error?: { type?: string; message?: string };
        } | null;
        if (!e) continue;
        const index = e.index ?? 0;
        if (e.type === 'error')
          throw ownKeyError(own, e.error?.type === 'rate_limit_error' ? 429 : 529, e.error?.message);
        if (e.type === 'message_start') start = e.message ?? {};
        else if (e.type === 'content_block_start' && e.content_block?.type === 'tool_use') {
          const { id, name } = e.content_block;
          yield { type: 'tool_call', index, ...(id ? { id } : {}), ...(name ? { name } : {}), argumentsDelta: '' };
        } else if (e.type === 'content_block_delta') {
          if (e.delta?.type === 'text_delta' && e.delta.text) yield { type: 'text', delta: e.delta.text };
          if (e.delta?.type === 'input_json_delta')
            yield { type: 'tool_call', index, argumentsDelta: e.delta.partial_json ?? '' };
        } else if (e.type === 'message_delta') {
          end = e.usage;
          finishReason = FINISH[e.delta?.stop_reason ?? ''] ?? 'unknown';
        }
      }
      yield {
        type: 'done',
        finishReason,
        usage: usageOf(start.usage, end),
        model: start.model ?? req.model,
        generationId: start.id ?? null,
      };
    },
  };
}
