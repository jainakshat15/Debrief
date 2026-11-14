import 'server-only';
import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import { batches, batchTeachers, enrollments } from '@/db/schema';
import { streamText, type AiToolCall } from '@/lib/ai';
import type { AssistantTool } from '@/lib/ai/tools';
import type { TeacherContext } from '@/lib/context';
import { getDb, type Db } from '@/lib/db';
import { isAppError, rateLimited, toPublicError } from '@/lib/errors';
import { FEATURE_CATALOG } from '@/lib/features/catalog';
import { errorForLog, logger } from '@/lib/logger';
import { track } from '@/lib/usage';
import type { PageContext } from '../lib/page-context';
import { readLabel } from '../lib/tool-labels';
import type { AssistantStreamEvent } from '../lib/types';
import { ASSISTANT_TASK, installDemoBrainIfFake } from './demo-brain';
import { appEventMessage, buildSystemPrompt } from './prompt';
import { actionViews, finishedActionEvent, proposeAction } from './proposals';
import { addMessage, modelHistory, threadForTurn, turnsSince, type ThreadRow } from './threads';
import { offeredTools, toAiTool, toolMessage } from './tools';

/**
 * One assistant turn: persist the teacher's message, then loop model ⇄ tools until the model answers in text.
 * Read tools run server-side at once (their output goes back to the model as data); action tools become proposals.
 * Emits stream events for the SSE route. Teacher's tier, `chat` task kind, metered as feature `assistant`.
 */
export { ASSISTANT_TASK };
const MAX_STEPS = 5;
export const RATE_LIMITS = { perMinute: 10, perDay: 300 } as const;

export interface TurnInput {
  threadId?: string;
  /** What the teacher typed. */
  message?: string;
  /** Continue after the teacher pressed Do it on this action (no typed message). */
  resumeActionId?: string;
  page: PageContext | null;
}

/** Throws RATE_LIMITED when the teacher has sent too many messages recently. */
export async function assertWithinRateLimit(ctx: TeacherContext, db: Db = getDb()): Promise<void> {
  const now = Date.now();
  const [minute, day] = await Promise.all([
    turnsSince(ctx, new Date(now - 60_000), db),
    turnsSince(ctx, new Date(now - 86_400_000), db),
  ]);
  if (minute >= RATE_LIMITS.perMinute) throw rateLimited(60);
  if (day >= RATE_LIMITS.perDay) throw rateLimited(3600);
}

export async function teacherBatches(ctx: TeacherContext, db: Db = getDb()) {
  return db
    .select({
      id: batches.id,
      name: batches.name,
      students: sql<number>`(select count(*)::int from ${enrollments} where ${enrollments.batchId} = ${batches.id})`,
    })
    .from(batches)
    .innerJoin(batchTeachers, eq(batchTeachers.batchId, batches.id))
    .where(
      and(eq(batches.orgId, ctx.orgId), eq(batchTeachers.userId, ctx.userId), isNull(batches.archivedAt)),
    )
    .orderBy(asc(batches.name))
    .limit(30);
}

/** Validates and prepares a turn before streaming starts (so errors return a normal JSON response). */
export async function prepareTurn(ctx: TeacherContext, input: TurnInput, db: Db = getDb()) {
  await assertWithinRateLimit(ctx, db);
  const thread = await threadForTurn(ctx, input.threadId, db);
  if (input.resumeActionId) {
    const text = await finishedActionEvent(ctx, input.resumeActionId, thread.id, db);
    await addMessage(thread, { role: 'system', content: appEventMessage(text) }, db);
  } else if (input.message) {
    await addMessage(thread, { role: 'user', content: input.message }, db);
    await track(ctx, 'assistant.message_sent', { page: input.page?.page ?? null });
  }
  return thread;
}

interface Emit {
  (event: AssistantStreamEvent): void;
}

async function handleToolCall(
  ctx: TeacherContext,
  thread: ThreadRow,
  messageId: string,
  call: AiToolCall,
  tools: Map<string, AssistantTool>,
  emit: Emit,
  db: Db,
): Promise<void> {
  const tool = tools.get(call.name);
  const reply = (payload: Record<string, unknown>) =>
    addMessage(thread, { role: 'tool', toolCallId: call.id, content: toolMessage(call.name, payload) }, db);

  if (!tool) {
    await reply({ error: 'This tool is not available to this teacher. Do not call it again.' });
    return;
  }
  let args: unknown;
  try {
    args = call.arguments.trim() ? (JSON.parse(call.arguments) as unknown) : {};
  } catch {
    await reply({ error: 'The arguments were not valid JSON.' });
    return;
  }
  const parsed = tool.input.safeParse(args);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .slice(0, 8)
      .map((i) => `${i.path.join('.') || '(input)'}: ${i.message}`);
    await reply({ error: 'Invalid arguments. Fix them and call the tool again.', issues });
    return;
  }

  if (tool.kind === 'action') {
    const row = await proposeAction(
      ctx,
      { threadId: thread.id, messageId, toolCallId: call.id, tool, input: parsed.data },
      db,
    );
    await reply({ status: 'proposed', actionId: row.id, summary: row.summary });
    const [view] = await actionViews(ctx, [row], db);
    if (view) emit({ type: 'action', action: view });
    return;
  }

  const label = readLabel(tool.name);
  emit({ type: 'tool', callId: call.id, label, status: 'running' });
  try {
    const data = await tool.run(parsed.data, ctx);
    await reply({ data: data ?? null });
    emit({ type: 'tool', callId: call.id, label, status: 'done' });
  } catch (error) {
    if (!isAppError(error))
      logger.error({ err: errorForLog(error), tool: tool.name }, 'assistant: read tool failed');
    const pub = toPublicError(error);
    await reply({ error: { code: pub.code, message: pub.message } });
    emit({ type: 'tool', callId: call.id, label, status: 'error' });
  }
}

/** Runs the turn and streams its events. The stream always ends with `done` (after an `error` if one happened). */
export function runTurn(
  ctx: TeacherContext,
  thread: ThreadRow,
  input: TurnInput,
  options: { signal?: AbortSignal; db?: Db; now?: Date } = {},
): ReadableStream<AssistantStreamEvent> {
  const db = options.db ?? getDb();
  installDemoBrainIfFake();
  let closed = false;
  return new ReadableStream<AssistantStreamEvent>({
    cancel() {
      closed = true;
    },
    async start(controller) {
      const emit: Emit = (event) => {
        if (closed) return;
        try {
          controller.enqueue(event);
        } catch {
          closed = true;
        }
      };
      emit({ type: 'thread', threadId: thread.id });
      try {
        const [tools, batchRows] = await Promise.all([offeredTools(ctx), teacherBatches(ctx, db)]);
        const toolMap = new Map(tools.map((t) => [t.name, t]));
        const aiTools = tools.map(toAiTool);
        const system = buildSystemPrompt({
          teacherName: ctx.viewer.name,
          workspace: { name: ctx.org.name, type: ctx.org.type },
          timeZone: ctx.timeZone,
          now: options.now ?? new Date(),
          batches: batchRows,
          features: [...ctx.features].map((k) => FEATURE_CATALOG[k].name),
          page: input.page,
        });

        for (let step = 0; step < MAX_STEPS; step++) {
          if (options.signal?.aborted) break;
          const messages = await modelHistory(thread, db);
          const last = step === MAX_STEPS - 1;
          const stream = streamText({
            feature: 'assistant',
            task: ASSISTANT_TASK,
            kind: 'chat',
            caller: ctx,
            system,
            messages,
            temperature: 0.3,
            maxTokens: 1_500,
            ...(aiTools.length
              ? { tools: aiTools, toolChoice: last ? ('none' as const) : ('auto' as const) }
              : {}),
            ...(options.signal ? { signal: options.signal } : {}),
          });
          let text = '';
          const calls: AiToolCall[] = [];
          let failed = false;
          let model: string | null = null;
          let usage: { promptTokens: number; completionTokens: number } | null = null;
          const reader = stream.events.getReader();
          for (;;) {
            const { value, done } = await reader.read();
            if (done) break;
            if (value.type === 'text') {
              // Text of a later step starts a new paragraph in the same bubble.
              if (!text.trim() && step > 0 && value.delta.trim()) emit({ type: 'text', delta: '\n\n' });
              text += value.delta;
              emit({ type: 'text', delta: value.delta });
            } else if (value.type === 'tool_call') {
              calls.push(value.call);
            } else if (value.type === 'done') {
              model = value.model;
              usage = value.usage;
            } else {
              failed = true;
              emit({ type: 'error', code: value.code, message: value.message });
            }
          }
          if (failed) break;
          const usable = last ? [] : calls;
          if (!text.trim() && !usable.length) break;
          const message = await addMessage(
            thread,
            {
              role: 'assistant',
              content: text,
              toolCalls: usable.map((c) => ({ id: c.id, name: c.name, arguments: c.arguments })),
              model,
              promptTokens: usage?.promptTokens ?? null,
              completionTokens: usage?.completionTokens ?? null,
            },
            db,
          );
          if (!usable.length) break;
          for (const call of usable) await handleToolCall(ctx, thread, message.id, call, toolMap, emit, db);
        }
      } catch (error) {
        const pub = toPublicError(error);
        if (!isAppError(error)) logger.error({ err: errorForLog(error) }, 'assistant: turn failed');
        emit({ type: 'error', code: pub.code, message: pub.message });
      }
      emit({ type: 'done', threadId: thread.id });
      if (!closed) {
        closed = true;
        controller.close();
      }
    },
  });
}
