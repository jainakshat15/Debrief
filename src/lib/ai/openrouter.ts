import 'server-only';
import { z } from 'zod';
import { AppError, external } from '@/lib/errors';
import { logger } from '@/lib/logger';
import type { Dialect } from './cloud';
import { portableSchema } from './portable-schema';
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
 * The same code talks to the other companies teachers connect themselves (`./cloud`), with their `dialect`.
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
  /** A company the teacher connected with their own key. */
  own?: { key: string; name: string; dialect: Dialect };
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
}).passthrough();

/** What only this company knows about a tool call (it goes back unchanged with the next message). */
function extraOf(call: z.infer<typeof toolCallSchema>): { extra?: Record<string, unknown> } {
  const extra = Object.fromEntries(
    Object.entries(call).filter(([k]) => !['id', 'index', 'type', 'function'].includes(k)),
  );
  return Object.keys(extra).length ? { extra } : {};
}

/** Mistral may answer with a list of parts; its thoughts are left out. */
const contentSchema = z
  .union([
    z.string(),
    z
      .array(z.object({ type: z.string(), text: z.string().optional() }).passthrough())
      .transform((parts) => parts.map((p) => (p.type === 'text' ? (p.text ?? '') : '')).join('')),
  ])
  .nullable()
  .optional();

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
                content: contentSchema,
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
                content: contentSchema,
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

/** Maps our request to the OpenRouter body, or that of another company with its `dialect`. Exported for tests. */
export function toOpenRouterBody(req: ProviderRequest, stream: boolean, dialect?: Dialect): Record<string, unknown> {
  if (dialect) return toDialectBody(req, stream, dialect);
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

function toDialectBody(req: ProviderRequest, stream: boolean, d: Dialect): Record<string, unknown> {
  const { temperature, responseFormat, pdfEngine: _pdf, maxTokens, ...rest } = req;
  const asObject = responseFormat && d.json === 'object';
  const body = toOpenRouterBody(
    {
      ...rest,
      ...(d.temperature && temperature !== undefined ? { temperature } : {}),
      ...(responseFormat && !asObject
        ? { responseFormat: { ...responseFormat, strict: true, schema: portableSchema(responseFormat.schema) } }
        : {}),
      messages: asObject ? withSchemaInPrompt(req.messages, responseFormat.schema) : req.messages,
    },
    stream,
  );
  if (maxTokens !== undefined || d.maxTokens) {
    const wanted = maxTokens === undefined ? Infinity : maxTokens + (d.spareTokens ?? 0);
    body[d.tokens ?? 'max_tokens'] = Math.min(wanted, d.maxTokens ?? Infinity);
  }
  if (asObject) body.response_format = { type: 'json_object' };
  if (stream && d.streamUsage) body.stream_options = { include_usage: true };
  if (d.toolSignature) signToolCalls(body.messages as Record<string, unknown>[]);
  return { ...body, ...d.body, ...(responseFormat ? d.jsonBody : {}) };
}

/** For models that only promise "some JSON": the shape is part of the instructions. */
export function withSchemaInPrompt(messages: readonly AiMessage[], schema: Record<string, unknown>): AiMessage[] {
  const text = `Reply with one JSON object and nothing else. It must match this JSON schema:\n${JSON.stringify(portableSchema(schema))}`;
  const [first, ...others] = messages;
  return first?.role === 'system'
    ? [{ role: 'system', content: `${first.content}\n\n${text}` }, ...others]
    : [{ role: 'system', content: text }, ...messages];
}

/** Gemini refuses calls without its signature; calls made by another model get its documented stand-in. */
function signToolCalls(messages: Record<string, unknown>[]): void {
  for (const m of messages) {
    for (const c of (m.tool_calls as Record<string, unknown>[] | undefined) ?? []) {
      c.extra_content ??= { google: { thought_signature: 'skip_thought_signature_validator' } };
    }
  }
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
                ...c.extra,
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
  const name = opts.own?.key ?? 'openrouter';
  const dialect = opts.own?.dialect;
  const toAppError = (status: number, message: string | undefined) =>
    opts.own ? ownKeyError(opts.own, status, message) : platformError(status, message);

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
            ...(name === 'openrouter'
              ? { 'http-referer': opts.appUrl, 'x-title': opts.appName ?? 'Debrief' }
              : {}),
          },
          body: JSON.stringify(body),
          signal: combined,
        });
        if (res.ok) return res;
        const text = await res.text().catch(() => '');
        const message = errorMessage(text);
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
    name,

    async chat(req) {
      const res = await post(toOpenRouterBody(req, false, dialect), req.signal);
      return readCompletion(await res.json().catch(() => null), req.model, toAppError);
    },

    async *stream(req): AsyncIterable<ProviderStreamChunk> {
      const res = await post(toOpenRouterBody(req, true, dialect), req.signal);
      if (!res.body)
        throw external('openrouter', undefined, { message: 'The AI service returned no stream.' });
      yield* readStream(res.body, req.model, toAppError);
    },
  };
}

type ToError = (status: number, message: string | undefined) => AppError;

/** Reads a complete answer in the usual chat format. */
export function readCompletion(value: unknown, model: string, toAppError: ToError = platformError): ProviderResponse {
  const json = completionSchema.safeParse(value);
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
    ...extraOf(c),
  }));
  return {
    text: choice.message.content ?? '',
    toolCalls,
    finishReason: mapFinishReason(choice.finish_reason),
    usage: mapUsage(data.usage),
    model: data.model ?? model,
    generationId: data.id ?? null,
  } satisfies ProviderResponse;
}

/** Reads a streamed answer in the usual chat format. */
export async function* readStream(
  body: ReadableStream<Uint8Array>,
  requested: string,
  toAppError: ToError = platformError,
): AsyncIterable<ProviderStreamChunk> {
  let finishReason: FinishReason = 'unknown';
  let usage: ProviderUsage = mapUsage(null);
  let model = requested;
  let generationId: string | null = null;
  for await (const data of sseData(body)) {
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
          ...extraOf(c),
        };
      }
      if (choice.finish_reason) finishReason = mapFinishReason(choice.finish_reason);
    }
  }
  yield { type: 'done', finishReason, usage, model, generationId };
}

/** The company's own words about what went wrong, from the shapes they use. */
export function errorMessage(text: string): string | undefined {
  let json: unknown = safeJson(text);
  if (Array.isArray(json)) json = json[0]; // Gemini
  const root = json as { error?: unknown; message?: unknown; detail?: unknown } | null;
  const parsed = errorSchema.safeParse(root?.error);
  if (parsed.success && parsed.data.message) return parsed.data.message;
  return [root?.error, root?.message, root?.detail].find((m): m is string => typeof m === 'string');
}

/**
 * A teacher's own key: say plainly what they can do about it. `ownKeyProblem` picks out what stays on their settings
 * page until it is fixed.
 */
export function ownKeyError(own: { key: string; name: string }, status: number, message: string | undefined): AppError {
  const cause = new Error(`${own.key} ${status}: ${message ?? 'error'}`);
  const badKey = status === 401 || status === 403 || (status === 400 && /api.?key/i.test(message ?? ''));
  if (badKey)
    return external(own.key, cause, {
      message: `${own.name} didn’t accept your key. Check it in Settings → AI.`,
      retryable: false,
    });
  // Google says the same for "too fast" and for "nothing left today".
  if (own.key === 'gemini' && status === 429)
    return external(own.key, cause, {
      message: 'You reached Google’s limit for now. Try again in a few minutes. If it goes on, today’s free part is used up.',
      retryAfterSec: 60,
    });
  if (status === 402 || /insufficient_quota|credit balance|exceeded your current quota/i.test(message ?? ''))
    return external(own.key, cause, {
      message: `Your ${own.name} account has no credit or its free limit is used up. Check it on their website, or choose another AI in Settings → AI.`,
      retryable: false,
    });
  if (status === 404)
    return external(own.key, cause, {
      message: `${own.name} doesn’t offer this model with your key. Choose another one in Settings → AI.`,
      retryable: false,
    });
  if (status === 429)
    return external(own.key, cause, {
      message: `${own.name} says that’s too much at once. Try again in a minute.`,
      retryAfterSec: 60,
    });
  if (status >= 400 && status < 500)
    return external(own.key, cause, {
      message: `${own.name} couldn’t do this${message ? `: ${message.slice(0, 160)}` : '.'}`,
      retryable: false,
    });
  return external(own.key, cause, { message: `${own.name} is not responding. Please try again shortly.` });
}

function platformError(status: number, message: string | undefined): AppError {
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

export function safeJson(text: string): ({ error?: unknown } & Record<string, unknown>) | null {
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
