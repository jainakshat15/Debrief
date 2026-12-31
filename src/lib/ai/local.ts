import 'server-only';
import { createHash } from 'node:crypto';
import { and, asc, eq, gt, inArray, isNull, lt, or, sql } from 'drizzle-orm';
import { aiConnections, aiLocalRequests, jobs } from '@/db/schema';
import { getDb } from '@/lib/db';
import { external } from '@/lib/errors';
import { runDueJobsNow } from '@/lib/jobs/queue';
import { jobScope, JobWaiting } from '@/lib/jobs/scope';
import { CLOUD_AI_OFFERED } from './cloud';
import { readStream, safeJson } from './openrouter';
import { portableSchema } from './portable-schema';
import type { AiMessage, AiProvider, ProviderRequest, ProviderResponse, ProviderStreamChunk } from './types';

/**
 * A model on the teacher's own computer. This website can't reach it, so a question is written down here, the desktop
 * app picks it up (`claimLocalWork`), asks the model and sends the answer back (`answerLocalWork`). A background job
 * waits in the queue meanwhile (`JobWaiting`); someone looking at a page waits for it.
 */
export type LocalRuntime = 'builtin' | 'ollama';
export interface LocalModel {
  userId: string;
  runtime: LocalRuntime;
  model: string;
  label: string;
  contextTokens: number;
  lastSeenAt: Date | null;
}

/** The app asks for work at least this often while it is open. */
export const APP_AWAY_MS = 100_000;
const SILENT_MS = 60_000;
const MAX_TRIES = 3;
const KEEP_MS = 3 * 86_400_000;
const JOB_GIVES_UP_MS = 7 * 86_400_000;
const MAX_PER_JOB = 80;
const ANSWER_TOKENS = 3500;
const POLL_MS = 600;
/** Vercel ends a request after 300 seconds. */
const WAIT_MS = 280_000;

const problem = (message: string, retryable = false) => external('local', undefined, { message, retryable });

const OR_CLOUD = CLOUD_AI_OFFERED ? ', or connect a cloud AI in Settings → AI' : '';

/** Text one question may hold, in characters. Hindi needs about one token for every two characters. */
export const localInputChars = (contextTokens: number) => Math.max(4000, (contextTokens - ANSWER_TOKENS - 2500) * 1.6);

const estimateTokens = (value: unknown) => {
  const text = JSON.stringify(value);
  const wide = text.replace(/[\u0000-\u024f]/g, '').length;
  return Math.ceil((text.length - wide) / 3.6 + wide / 1.8);
};

function plainMessages(messages: readonly AiMessage[]): AiMessage[] {
  return messages.map((m) => {
    if (m.role !== 'user' || typeof m.content === 'string') return m;
    if (m.content.some((p) => p.type !== 'text'))
      throw problem(
        `The AI on your computer can’t read pictures or scanned files. Paste the text instead${OR_CLOUD}.`,
      );
    return { ...m, content: m.content.map((p) => (p.type === 'text' ? p.text : '')).join('\n') };
  });
}

const LONG_RESULT = 3000;

/**
 * A long chat for a model that remembers less: long results of tools are cut first, then the oldest turns go. A turn
 * goes as a whole, so no tool result is left without its question.
 */
export function fitChat(messages: AiMessage[], room: number): AiMessage[] {
  if (estimateTokens(messages) <= room) return messages;
  let out = messages.map((m) =>
    m.role === 'tool' && m.content.length > LONG_RESULT ? { ...m, content: `${m.content.slice(0, LONG_RESULT)} … (cut)` } : m,
  );
  while (estimateTokens(out) > room) {
    const start = out.findIndex((m) => m.role !== 'system');
    const next = out.findIndex((m, i) => i > start && m.role === 'user');
    if (start < 0 || next < 0) break; // only the last turn is left
    out = [...out.slice(0, start), ...out.slice(next)];
  }
  return out;
}

/**
 * What the app sends to the engine. Built here, so improving it doesn't need a new version of the app. Always a stream:
 * the app then knows that the model is alive, and can stop it.
 */
export function localBody(local: LocalModel, req: ProviderRequest) {
  const answer = Math.min(req.maxTokens ?? ANSWER_TOKENS, ANSWER_TOKENS);
  const forTools = req.tools ? estimateTokens(req.tools) : 0;
  const room = local.contextTokens - forTools - answer;
  let messages = plainMessages(req.messages);
  let warmer = 0;
  if (!req.responseFormat) messages = fitChat(messages, room);
  else if (messages.at(-2)?.role === 'assistant' && estimateTokens(messages) > room) {
    // "Correct your answer" doesn't fit next to a long text: ask again from the start, a little differently.
    messages = messages.slice(0, -2);
    warmer = 0.2;
  }
  const asked = estimateTokens(messages) + forTools;
  if (asked + 256 > local.contextTokens)
    throw problem(`This is too much text for the AI on your computer. Use a shorter part${OR_CLOUD}.`);
  const maxTokens = Math.min(answer, local.contextTokens - asked);
  const schema = req.responseFormat ? portableSchema(req.responseFormat.schema) : null;
  const tools = req.tools?.length && req.toolChoice !== 'none' ? req.tools : null;
  const wireTools = tools?.map((t) => ({
    type: 'function',
    function: { name: t.name, description: t.description, parameters: t.parameters },
  }));
  const temperature = (req.temperature ?? 0.3) + warmer;

  if (local.runtime === 'ollama')
    return {
      path: '/api/chat',
      body: {
        model: local.model,
        messages: messages.map(toOllamaMessage),
        stream: true,
        think: false,
        truncate: false,
        keep_alive: '10m',
        options: { num_ctx: local.contextTokens, num_predict: maxTokens, temperature },
        ...(schema ? { format: schema } : {}),
        ...(wireTools ? { tools: wireTools } : {}),
      },
    };
  return {
    path: '/v1/chat/completions',
    body: {
      model: local.model,
      messages: messages.map(toWire),
      stream: true,
      stream_options: { include_usage: true },
      max_tokens: maxTokens,
      temperature,
      // Small models are slow at thinking first, and it isn't needed here.
      chat_template_kwargs: { enable_thinking: false },
      reasoning_budget_tokens: 0,
      ...(schema
        ? { response_format: { type: 'json_schema', json_schema: { name: 'answer', strict: true, schema } } }
        : {}),
      ...(wireTools ? { tools: wireTools, tool_choice: 'auto' } : {}),
    },
  };
}

function toWire(m: AiMessage): Record<string, unknown> {
  if (m.role === 'tool') return { role: 'tool', content: m.content, tool_call_id: m.toolCallId };
  if (m.role !== 'assistant' || !m.toolCalls?.length) return { role: m.role, content: m.content };
  return {
    role: 'assistant',
    content: m.content,
    tool_calls: m.toolCalls.map((c) => ({
      id: c.id,
      type: 'function',
      function: { name: c.name, arguments: c.arguments || '{}' },
    })),
  };
}

function toOllamaMessage(m: AiMessage): Record<string, unknown> {
  if (m.role !== 'assistant' || !m.toolCalls?.length) return { role: m.role, content: m.content };
  return {
    role: 'assistant',
    content: m.content,
    tool_calls: m.toolCalls.map((c) => ({
      function: { name: c.name, arguments: safeJson(c.arguments || '{}') ?? {} },
    })),
  };
}

// ---------------------------------------------------------------- reading answers

interface OllamaChunk {
  model?: string;
  error?: string;
  message?: { content?: string; tool_calls?: { id?: string; function?: { name?: string; arguments?: unknown } }[] };
  done?: boolean;
  done_reason?: string;
  prompt_eval_count?: number;
  eval_count?: number;
}

/** Ollama: one JSON object per line. */
function* ollamaChunks(lines: readonly string[], model: string, calls: { n: number }): Generator<ProviderStreamChunk> {
  for (const line of lines) {
    const c = safeJson(line) as OllamaChunk | null;
    if (!c) continue;
    if (c.error) throw problem(`Ollama says: ${c.error.slice(0, 200)}`);
    if (c.message?.content) yield { type: 'text', delta: c.message.content };
    for (const t of c.message?.tool_calls ?? []) {
      const index = calls.n++;
      yield {
        type: 'tool_call',
        index,
        id: t.id ?? `call_${index}`,
        name: t.function?.name ?? '',
        argumentsDelta: JSON.stringify(t.function?.arguments ?? {}),
      };
    }
    if (c.done) {
      const [promptTokens, completionTokens] = [c.prompt_eval_count ?? 0, c.eval_count ?? 0];
      yield {
        type: 'done',
        finishReason: c.done_reason === 'length' ? 'length' : calls.n ? 'tool_calls' : 'stop',
        usage: { promptTokens, completionTokens, totalTokens: promptTokens + completionTokens, costUsd: null },
        model: c.model ?? model,
        generationId: null,
      };
    }
  }
}

/** The answer so far, in pieces, as what the engine meant by it. Teachers see our name for the model, not the file's. */
async function* readAnswer(local: LocalModel, parts: AsyncGenerator<string>): AsyncIterable<ProviderStreamChunk> {
  const chunks =
    local.runtime === 'ollama' ? readLines(parts, local.model) : readStream(asBytes(parts), local.model, engineError);
  for await (const c of chunks) yield c.type === 'done' ? { ...c, model: local.label } : c;
}

const engineError = (_status: number, message?: string) =>
  problem(`The AI on your computer had a problem: ${(message ?? 'it stopped').slice(0, 200)}`);

async function readWhole(local: LocalModel, parts: AsyncGenerator<string>): Promise<ProviderResponse> {
  let text = '';
  const calls = new Map<number, { id: string; name: string; arguments: string }>();
  for await (const c of readAnswer(local, parts)) {
    if (c.type === 'text') text += c.delta;
    else if (c.type === 'tool_call') {
      const call = calls.get(c.index) ?? { id: c.id ?? `call_${c.index}`, name: '', arguments: '' };
      call.name ||= c.name ?? '';
      call.arguments += c.argumentsDelta;
      calls.set(c.index, call);
    } else {
      const { finishReason, usage, model, generationId } = c;
      return { text, toolCalls: [...calls.values()], finishReason, usage, model, generationId };
    }
  }
  throw problem('The AI on your computer stopped in the middle. Try again.', true);
}

async function* once(text: string): AsyncGenerator<string> {
  yield text;
}

// ---------------------------------------------------------------- asking

type Row = Pick<typeof aiLocalRequests.$inferSelect, 'id' | 'status' | 'answer' | 'error' | 'readAt'>;
/** Only what is new in the answer: this is asked again and again. */
const rowFrom = (seen: number) => ({
  id: aiLocalRequests.id,
  status: aiLocalRequests.status,
  answer: sql<string>`substr(${aiLocalRequests.answer}, ${seen + 1})`,
  length: sql<number>`length(${aiLocalRequests.answer})::int`,
  error: aiLocalRequests.error,
  readAt: aiLocalRequests.readAt,
});

async function ask(local: LocalModel, req: ProviderRequest): Promise<Row> {
  const scope = jobScope.getStore();
  const { path, body } = localBody(local, req);
  const key = createHash('sha256')
    .update(JSON.stringify([local.userId, scope?.jobId ?? null, path, body]))
    .digest('hex');
  const db = getDb();
  if (scope) {
    scope.usedLocalAi = true;
    if (Date.now() - scope.createdAt.getTime() > JOB_GIVES_UP_MS)
      throw problem('The Debrief app wasn’t opened for a week, so this was stopped. Open the app and try again.');
    const [count] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(aiLocalRequests)
      .where(eq(aiLocalRequests.jobId, scope.jobId));
    if ((count?.n ?? 0) > MAX_PER_JOB) throw problem('This is too long for the AI on your computer.');
  } else if (!local.lastSeenAt || Date.now() - local.lastSeenAt.getTime() > APP_AWAY_MS) {
    throw problem(
      `Your AI runs on your computer. Open the Debrief app there, wait a few seconds and try again.`,
      true,
    );
  }
  await db
    .insert(aiLocalRequests)
    .values({
      userId: local.userId,
      key,
      jobId: scope?.jobId ?? null,
      path,
      body,
      expiresAt: new Date(Date.now() + KEEP_MS),
    })
    .onConflictDoNothing({ target: aiLocalRequests.key });
  const [row] = await db.select(rowFrom(0)).from(aiLocalRequests).where(eq(aiLocalRequests.key, key)).limit(1);
  if (!row) throw problem('Try again in a moment.', true);
  return row;
}

const forget = async (id: string): Promise<void> => {
  await getDb().delete(aiLocalRequests).where(eq(aiLocalRequests.id, id));
};

/** The answer in pieces as it grows, until it is complete. */
async function* follow(id: string, signal: AbortSignal | undefined): AsyncGenerator<string> {
  const until = Date.now() + WAIT_MS;
  let seen = 0;
  for (;;) {
    const [row] = await getDb().select(rowFrom(seen)).from(aiLocalRequests).where(eq(aiLocalRequests.id, id)).limit(1);
    if (!row) throw problem('This was stopped.');
    if (row.status === 'failed') {
      await forget(id);
      throw problem(row.error ?? 'The AI on your computer stopped. Try again.', true);
    }
    if (row.length < seen) throw problem('The AI on your computer had to start over. Try again.', true);
    if (row.answer) yield row.answer;
    seen = row.length;
    if (row.status === 'done') return;
    if (signal?.aborted) {
      await forget(id); // the app notices and stops the model
      if (signal.reason instanceof DOMException && signal.reason.name === 'TimeoutError')
        throw problem('Your computer needs longer than we can wait. Ask something shorter, or use a smaller model.');
      throw external('local', signal.reason, { message: 'The AI request was cancelled.', retryable: false });
    }
    if (Date.now() > until)
      throw problem('Your computer is still working on this. Try again in a minute; it goes on from there.', true);
    await new Promise((r) => setTimeout(r, POLL_MS));
  }
}

export function createLocalProvider(local: LocalModel): AiProvider {
  return {
    name: 'local',

    async chat(req) {
      const row = await ask(local, req);
      if (jobScope.getStore()) {
        if (row.status === 'done') {
          // Kept until the job ends: it starts over after every answer.
          const answer = await readWhole(local, once(row.answer));
          if (!row.readAt)
            await getDb().update(aiLocalRequests).set({ readAt: new Date() }).where(eq(aiLocalRequests.id, row.id));
          return { ...answer, again: !!row.readAt, forget: () => forget(row.id) };
        }
        if (row.status !== 'failed') throw new JobWaiting(row.id);
        await forget(row.id);
        throw problem(row.error ?? 'The AI on your computer stopped.', true);
      }
      const answer = await readWhole(local, follow(row.id, req.signal));
      await forget(row.id);
      return answer;
    },

    async *stream(req) {
      const row = await ask(local, req);
      try {
        yield* readAnswer(local, follow(row.id, req.signal));
      } finally {
        await forget(row.id);
      }
    },
  };
}

async function* readLines(parts: AsyncIterable<string>, model: string): AsyncIterable<ProviderStreamChunk> {
  let rest = '';
  const calls = { n: 0 };
  for await (const part of parts) {
    const lines = (rest + part).split('\n');
    rest = lines.pop() ?? '';
    yield* ollamaChunks(lines, model, calls);
  }
  yield* ollamaChunks([rest], model, calls);
}

function asBytes(parts: AsyncGenerator<string>): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream({
    async pull(controller) {
      try {
        const { value, done } = await parts.next();
        if (done) controller.close();
        else controller.enqueue(encoder.encode(value));
      } catch (error) {
        controller.error(error);
      }
    },
  });
}

// ---------------------------------------------------------------- the app's side

export interface LocalWork {
  id: string;
  runtime: LocalRuntime;
  path: string;
  body: Record<string, unknown>;
  /** Someone is watching the answer appear. */
  live: boolean;
  /** Which attempt this is. Sent back with every piece, so a computer that woke up late can't write into it. */
  turn: number;
}

/** What this computer can run: ids of our models, and whatever Ollama has. */
export type LocalModels = Record<LocalRuntime, readonly string[]>;

/**
 * The next question for this teacher's computer. People who are waiting go before background work. A question whose
 * app went silent (closed, lost power) is given out again, a few times. A teacher's other computer, without the model,
 * gets nothing.
 */
export async function claimLocalWork(
  userId: string,
  has: LocalModels,
): Promise<{ on: boolean; work: LocalWork | null }> {
  const db = getDb();
  const now = new Date();
  const can = (Object.keys(has) as LocalRuntime[])
    .filter((r) => has[r].length)
    .map((r) => and(eq(aiConnections.runtime, r), inArray(aiConnections.model, [...has[r]])));
  if (!can.length) return { on: false, work: null };
  const [on] = await db
    .update(aiConnections)
    .set({ lastSeenAt: now })
    .where(
      and(
        eq(aiConnections.userId, userId),
        eq(aiConnections.provider, 'local'),
        eq(aiConnections.active, true),
        or(...can),
      ),
    )
    .returning({ runtime: aiConnections.runtime });
  if (!on) return { on: false, work: null };

  await db.delete(aiLocalRequests).where(lt(aiLocalRequests.expiresAt, now));
  const silent = and(
    eq(aiLocalRequests.status, 'running'),
    lt(aiLocalRequests.heartbeatAt, new Date(now.getTime() - SILENT_MS)),
  );
  const crashed = await db
    .update(aiLocalRequests)
    .set({ status: 'failed', error: 'The AI on your computer stopped several times. Try a smaller model.' })
    .where(and(eq(aiLocalRequests.userId, userId), silent, sql`${aiLocalRequests.tries} >= ${MAX_TRIES}`))
    .returning({ id: aiLocalRequests.id });
  await wakeJobs(crashed.map((c) => c.id));

  const next = db
    .select({ id: aiLocalRequests.id })
    .from(aiLocalRequests)
    .where(and(eq(aiLocalRequests.userId, userId), or(eq(aiLocalRequests.status, 'pending'), silent)))
    .orderBy(sql`${aiLocalRequests.jobId} is not null`, asc(aiLocalRequests.createdAt))
    .limit(1)
    .for('update', { skipLocked: true });
  const [work] = await db
    .update(aiLocalRequests)
    .set({ status: 'running', heartbeatAt: now, answer: '', tries: sql`${aiLocalRequests.tries} + 1` })
    .where(inArray(aiLocalRequests.id, next))
    .returning({
      id: aiLocalRequests.id,
      path: aiLocalRequests.path,
      body: aiLocalRequests.body,
      jobId: aiLocalRequests.jobId,
      turn: aiLocalRequests.tries,
    });
  if (!work) return { on: true, work: null };
  const { jobId, ...rest } = work;
  return { on: true, work: { ...rest, runtime: on.runtime ?? 'builtin', live: jobId === null } };
}

/**
 * News about a question: more of the answer, a sign of life, the end, or what went wrong. `false`: nobody wants the
 * answer any more and the app should stop the model.
 */
export async function answerLocalWork(
  userId: string,
  id: string,
  news: { turn: number; at?: number; add?: string; done?: boolean; error?: string; again?: boolean },
): Promise<{ wanted: boolean }> {
  const status = news.error ? 'failed' : news.done ? 'done' : news.again ? 'pending' : 'running';
  const db = getDb();
  // An answer can take longer than the app may be silent: it is still there.
  await db
    .update(aiConnections)
    .set({ lastSeenAt: new Date() })
    .where(and(eq(aiConnections.userId, userId), eq(aiConnections.provider, 'local')));
  const { answer } = aiLocalRequests;
  const [row] = await db
    .update(aiLocalRequests)
    .set({
      status,
      heartbeatAt: new Date(),
      ...(news.error ? { error: news.error } : {}),
      // `at`: how much was sent before. A piece that arrives twice (its receipt got lost) is added once.
      ...(news.add
        ? { answer: sql`case when length(${answer}) = ${news.at ?? 0}::int then ${answer} || ${news.add} else ${answer} end` }
        : {}),
      ...(news.again ? { tries: sql`greatest(${aiLocalRequests.tries} - 1, 0)` } : {}),
    })
    .where(
      and(
        eq(aiLocalRequests.id, id),
        eq(aiLocalRequests.userId, userId),
        eq(aiLocalRequests.status, 'running'),
        eq(aiLocalRequests.tries, news.turn),
      ),
    )
    .returning({ id: aiLocalRequests.id });
  if (row && (status === 'done' || status === 'failed')) await wakeJobs([row.id]);
  return { wanted: !!row };
}

async function wakeJobs(requestIds: string[]): Promise<void> {
  if (!requestIds.length) return;
  const woken = await getDb()
    .update(jobs)
    .set({ runAt: sql`now()`, waitingFor: null })
    .where(and(inArray(jobs.waitingFor, requestIds), eq(jobs.status, 'queued')))
    .returning({ id: jobs.id });
  if (woken.length) runDueJobsNow();
}

/** The teacher switched to another AI: open questions are dropped and waiting jobs ask the new one. */
export async function dropLocalWork(userId: string): Promise<void> {
  const rows = await getDb()
    .delete(aiLocalRequests)
    .where(eq(aiLocalRequests.userId, userId))
    .returning({ id: aiLocalRequests.id });
  await wakeJobs(rows.map((r) => r.id));
}

/** How many questions wait for this teacher's computer. */
export async function waitingLocalWork(userId: string): Promise<number> {
  const [row] = await getDb()
    .select({ n: sql<number>`count(*)::int` })
    .from(aiLocalRequests)
    .where(
      and(
        eq(aiLocalRequests.userId, userId),
        inArray(aiLocalRequests.status, ['pending', 'running']),
        gt(aiLocalRequests.expiresAt, new Date()),
        or(isNull(aiLocalRequests.error), eq(aiLocalRequests.error, '')),
      ),
    );
  return row?.n ?? 0;
}
