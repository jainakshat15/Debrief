import 'server-only';
import { z } from 'zod';
import { AppError, external } from '@/lib/errors';
import { logger } from '@/lib/logger';
import type {
  AiMessage,
  AiProvider,
  AiUserContent,
  AiToolCall,
  FinishReason,
  ProviderRequest,
  ProviderResponse,
  ProviderStreamChunk,
  ProviderUsage,
} from './types';

/**
 * OpenRouter provider: OpenAI-compatible `POST /chat/completions` over fetch (no SDK).
 * Usage (tokens + `cost` in credits/USD) is returned on every response, and on the final stream chunk.
 */
export interface OpenRouterOptions {
  apiKey: string;
  baseUrl: string;
  timeoutMs: number;
  maxRetries: number;
  appUrl: string;
  appName?: string;
  fetch?: typeof fetch;
  /** For tests: no real sleeping between retries. */
  sleep?: (ms: number) => Promise<void>;
}

const usageSchema = z
  .object({
    prompt_tokens: z.number().nonnegative().optional(),
    completion_tokens: z.number().nonnegative().optional(),
    total_tokens: z.number().nonnegative().optional(),
    cost: z.number().nonnegative().nullable().optional(),
  })
  .passthrough();

const toolCallSchema = z.object({
  id: z.string().optional(),
  index: z.number().int().optional(),
  type: z.string().optional(),
  function: z.object({ name: z.string().optional(), arguments: z.string().optional() }).passthrough(),
});

const errorSchema = z
  .object({ code: z.union([z.number(), z.string()]).optional(), message: z.string().optional() })
  .passthrough();

const completionSchema = z
  .object({
    id: z.string().optional(),
    model: z.string().optional(),
    choices: z
      .array(
        z
          .object({
            finish_reason: z.string().nullable().optional(),
            message: z
              .object({
                content: z.string().nullable().optional(),
                tool_calls: z.array(toolCallSchema).nullable().optional(),
              })
              .passthrough(),
            error: errorSchema.optional(),
          })
          .passthrough(),
      )
      .default([]),
    usage: usageSchema.optional(),
    error: errorSchema.optional(),
  })
  .passthrough();

const chunkSchema = z
  .object({
    id: z.string().optional(),
    model: z.string().optional(),
    choices: z
      .array(
        z
          .object({
            finish_reason: z.string().nullable().optional(),
            delta: z
              .object({
                content: z.string().nullable().optional(),
                tool_calls: z.array(toolCallSchema).nullable().optional(),
              })
              .passthrough()
              .optional(),
          })
          .passthrough(),
      )
      .default([]),
    usage: usageSchema.nullable().optional(),
    error: errorSchema.optional(),
  })
  .passthrough();

export function mapFinishReason(reason: string | null | undefined): FinishReason {
  switch (reason) {
    case 'stop':
    case 'length':
    case 'tool_calls':
    case 'content_filter':
    case 'error':
      return reason;
    case 'end_turn':
      return 'stop';
    case 'max_tokens':
      return 'length';
    default:
      return 'unknown';
  }
}

function mapUsage(u: z.infer<typeof usageSchema> | null | undefined): ProviderUsage {
  const promptTokens = u?.prompt_tokens ?? 0;
  const completionTokens = u?.completion_tokens ?? 0;
  return {
    promptTokens,
    completionTokens,
    totalTokens: u?.total_tokens ?? promptTokens + completionTokens,
    costUsd: u?.cost ?? null,
  };
}

/** Maps our request to the OpenRouter body. Exported for tests. */
export function toOpenRouterBody(req: ProviderRequest, stream: boolean): Record<string, unknown> {
  const body: Record<string, unknown> = {
    model: req.model,
    messages: req.messages.map(toWireMessage),
    stream,
  };
  if (req.temperature !== undefined) body.temperature = req.temperature;
  if (req.pdfEngine) body.plugins = [{ id: 'file-parser', pdf: { engine: req.pdfEngine } }];
  if (req.maxTokens !== undefined) body.max_tokens = req.maxTokens;
  if (req.responseFormat) {
    body.response_format = {
      type: 'json_schema',
      json_schema: {
        name: req.responseFormat.name,
        strict: req.responseFormat.strict,
        schema: req.responseFormat.schema,
      },
    };
  }
  if (req.tools?.length) {
    body.tools = req.tools.map((t) => ({
      type: 'function',
      function: { name: t.name, description: t.description, parameters: t.parameters },
    }));
    if (req.toolChoice) {
      body.tool_choice =
        typeof req.toolChoice === 'string'
          ? req.toolChoice
          : { type: 'function', function: { name: req.toolChoice.name } };
    }
  }
  return body;
}

function toWireMessage(m: AiMessage): Record<string, unknown> {
  switch (m.role) {
    case 'assistant':
      return {
        role: 'assistant',
        content: m.content,
        ...(m.toolCalls?.length
          ? {
              tool_calls: m.toolCalls.map((c) => ({
                id: c.id,
                type: 'function',
                function: { name: c.name, arguments: c.arguments },
              })),
            }
          : {}),
      };
    case 'tool':
      return { role: 'tool', content: m.content, tool_call_id: m.toolCallId };
    case 'user':
      return { role: 'user', content: toWireContent(m.content) };
    default:
      return { role: m.role, content: m.content };
  }
}

/** User content → OpenAI/OpenRouter content parts (`text`, `image_url`, `file` with a base64 PDF data URL). */
function toWireContent(content: AiUserContent): string | Record<string, unknown>[] {
  if (typeof content === 'string') return content;
  return content.map((part) => {
    switch (part.type) {
      case 'text':
        return { type: 'text', text: part.text };
      case 'image':
        return { type: 'image_url', image_url: { url: part.url, ...(part.detail ? { detail: part.detail } : {}) } };
      case 'file':
        return { type: 'file', file: { filename: part.filename, file_data: part.data } };
    }
  });
}

function isRetryableStatus(status: number): boolean {
  return status === 408 || status === 429 || status >= 500;
}

function retryAfterMs(res: Response, attempt: number): number {
  const header = res.headers.get('retry-after');
  const secs = header ? Number(header) : NaN;
  if (Number.isFinite(secs) && secs >= 0) return Math.min(secs * 1000, 30_000);
  return Math.min(500 * 2 ** attempt, 8000);
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export function createOpenRouterProvider(opts: OpenRouterOptions): AiProvider {
  const doFetch = opts.fetch ?? fetch;
  const sleep = opts.sleep ?? defaultSleep;

  async function post(body: Record<string, unknown>, signal: AbortSignal | undefined): Promise<Response> {
    let lastError: unknown;
    for (let attempt = 0; attempt <= opts.maxRetries; attempt++) {
      const timeout = AbortSignal.timeout(opts.timeoutMs);
      const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
      try {
        const res = await doFetch(`${opts.baseUrl}/chat/completions`, {
          method: 'POST',
          headers: {
            authorization: `Bearer ${opts.apiKey}`,
            'content-type': 'application/json',
            'http-referer': opts.appUrl,
            'x-title': opts.appName ?? 'Debrief',
          },
          body: JSON.stringify(body),
          signal: combined,
        });
        if (res.ok) return res;
        const text = await res.text().catch(() => '');
        const parsed = errorSchema.safeParse(safeJson(text)?.error);
        const message = parsed.success ? parsed.data.message : undefined;
        if (isRetryableStatus(res.status) && attempt < opts.maxRetries) {
          logger.warn({ status: res.status, attempt }, 'openrouter: retrying');
          await sleep(retryAfterMs(res, attempt));
          lastError = new Error(`OpenRouter ${res.status}: ${message ?? 'error'}`);
          continue;
        }
        throw toAppError(res.status, message);
      } catch (error) {
        if (error instanceof AppError) throw error;
        if (signal?.aborted)
          throw external('openrouter', error, { message: 'The AI request was cancelled.', retryable: false });
        lastError = error;
        if (attempt < opts.maxRetries) {
          logger.warn({ attempt, timeout: timeout.aborted }, 'openrouter: network error, retrying');
          await sleep(Math.min(500 * 2 ** attempt, 8000));
          continue;
        }
      }
    }
    throw external('openrouter', lastError, {
      message: 'The AI service is not responding. Please try again shortly.',
    });
  }

  return {
    name: 'openrouter',

    async chat(req) {
      const res = await post(toOpenRouterBody(req, false), req.signal);
      const json = completionSchema.safeParse(await res.json().catch(() => null));
      if (!json.success)
        throw external('openrouter', json.error, {
          message: 'The AI service returned an unexpected response.',
        });
      const data = json.data;
      if (data.error) throw toAppError(Number(data.error.code) || 502, data.error.message);
      const choice = data.choices[0];
      if (!choice) throw external('openrouter', undefined, { message: 'The AI service returned no answer.' });
      if (choice.error) throw toAppError(Number(choice.error.code) || 502, choice.error.message);
      const toolCalls: AiToolCall[] = (choice.message.tool_calls ?? []).map((c, i) => ({
        id: c.id ?? `call_${i}`,
        name: c.function.name ?? '',
        arguments: c.function.arguments ?? '{}',
      }));
      return {
        text: choice.message.content ?? '',
        toolCalls,
        finishReason: mapFinishReason(choice.finish_reason),
        usage: mapUsage(data.usage),
        model: data.model ?? req.model,
        generationId: data.id ?? null,
      } satisfies ProviderResponse;
    },

    async *stream(req): AsyncIterable<ProviderStreamChunk> {
      const res = await post(toOpenRouterBody(req, true), req.signal);
      if (!res.body)
        throw external('openrouter', undefined, { message: 'The AI service returned no stream.' });
      let finishReason: FinishReason = 'unknown';
      let usage: ProviderUsage = mapUsage(null);
      let model = req.model;
      let generationId: string | null = null;
      for await (const data of sseData(res.body)) {
        if (data === '[DONE]') break;
        const parsed = chunkSchema.safeParse(safeJson(data));
        if (!parsed.success) continue; // comments / keep-alives / unknown frames
        const chunk = parsed.data;
        if (chunk.error) throw toAppError(Number(chunk.error.code) || 502, chunk.error.message);
        if (chunk.model) model = chunk.model;
        if (chunk.id) generationId = chunk.id;
        if (chunk.usage) usage = mapUsage(chunk.usage);
        for (const choice of chunk.choices) {
          const delta = choice.delta;
          if (delta?.content) yield { type: 'text', delta: delta.content };
          for (const [i, c] of (delta?.tool_calls ?? []).entries()) {
            yield {
              type: 'tool_call',
              index: c.index ?? i,
              ...(c.id ? { id: c.id } : {}),
              ...(c.function.name ? { name: c.function.name } : {}),
              argumentsDelta: c.function.arguments ?? '',
            };
          }
          if (choice.finish_reason) finishReason = mapFinishReason(choice.finish_reason);
        }
      }
      yield { type: 'done', finishReason, usage, model, generationId };
    },
  };
}

function toAppError(status: number, message: string | undefined): AppError {
  if (status === 402) {
    return external('openrouter', new Error(message ?? 'Payment required'), {
      message: 'AI credits are exhausted. Please contact support.',
      retryable: false,
    });
  }
  if (status === 429) {
    return external('openrouter', new Error(message ?? 'Rate limited'), {
      message: 'The AI service is busy. Please try again in a minute.',
      retryAfterSec: 60,
    });
  }
  if (status >= 400 && status < 500) {
    return external('openrouter', new Error(`OpenRouter ${status}: ${message ?? 'bad request'}`), {
      message: 'The AI request was rejected.',
      retryable: false,
    });
  }
  return external('openrouter', new Error(`OpenRouter ${status}: ${message ?? 'error'}`));
}

function safeJson(text: string): ({ error?: unknown } & Record<string, unknown>) | null {
  try {
    const v: unknown = JSON.parse(text);
    return v && typeof v === 'object' ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

const NL = String.fromCharCode(10);

function dataOf(event: string): string {
  return event
    .split(NL)
    .filter((l) => l.startsWith('data:'))
    .map((l) => l.slice(5).replace(/^ /, ''))
    .join(NL);
}

/** Parses an SSE byte stream into `data:` payloads. */
export async function* sseData(body: ReadableStream<Uint8Array>): AsyncIterable<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer = (buffer + decoder.decode(value, { stream: true })).replace(/\r\n?/g, NL);
      let idx: number;
      while ((idx = buffer.indexOf(NL + NL)) !== -1) {
        const data = dataOf(buffer.slice(0, idx));
        buffer = buffer.slice(idx + 2);
        if (data) yield data;
      }
    }
    const tail = dataOf(buffer);
    if (tail) yield tail;
  } finally {
    reader.releaseLock();
  }
}
