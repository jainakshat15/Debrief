import 'server-only';
import { and, asc, desc, eq, gte, inArray, isNull, sql } from 'drizzle-orm';
import { assistantActions, assistantMessages, assistantThreads, type StoredToolCall } from '@/db/schema';
import type { AiMessage } from '@/lib/ai';
import type { TeacherContext } from '@/lib/context';
import { getDb, type Db } from '@/lib/db';
import { notFound } from '@/lib/errors';
import type { ChatMessage, ThreadView } from '../lib/types';
import { actionViews } from './proposals';
import { toolMessage } from './tools';

/**
 * Threads and messages. One open thread per teacher per workspace; "Clear history" archives it and the next message
 * starts a new one. Rows are always scoped by orgId and the teacher's userId.
 */
export type ThreadRow = typeof assistantThreads.$inferSelect;
export type MessageRow = typeof assistantMessages.$inferSelect;
type ActionRow = typeof assistantActions.$inferSelect;

/** Strictly increasing timestamps so messages written in the same millisecond keep their order. */
let lastStamp = 0;
export function nextStamp(): Date {
  lastStamp = Math.max(Date.now(), lastStamp + 1);
  return new Date(lastStamp);
}

export async function currentThread(ctx: TeacherContext, db: Db = getDb()): Promise<ThreadRow | null> {
  const [row] = await db
    .select()
    .from(assistantThreads)
    .where(
      and(
        eq(assistantThreads.orgId, ctx.orgId),
        eq(assistantThreads.userId, ctx.userId),
        isNull(assistantThreads.archivedAt),
      ),
    )
    .orderBy(desc(assistantThreads.updatedAt))
    .limit(1);
  return row ?? null;
}

/** The thread a message goes to: the given one (must be the teacher's, open), else the current one or a new one. */
export async function threadForTurn(
  ctx: TeacherContext,
  threadId: string | undefined,
  db: Db = getDb(),
): Promise<ThreadRow> {
  if (threadId) {
    const [row] = await db
      .select()
      .from(assistantThreads)
      .where(
        and(
          eq(assistantThreads.id, threadId),
          eq(assistantThreads.orgId, ctx.orgId),
          eq(assistantThreads.userId, ctx.userId),
          isNull(assistantThreads.archivedAt),
        ),
      )
      .limit(1);
    if (!row) throw notFound('Conversation');
    return row;
  }
  const open = await currentThread(ctx, db);
  if (open) return open;
  const [created] = await db
    .insert(assistantThreads)
    .values({ orgId: ctx.orgId, userId: ctx.userId })
    .returning();
  return created!;
}

export async function addMessage(
  thread: ThreadRow,
  message: {
    role: MessageRow['role'];
    content: string;
    toolCalls?: StoredToolCall[] | null;
    toolCallId?: string | null;
    model?: string | null;
    promptTokens?: number | null;
    completionTokens?: number | null;
  },
  db: Db = getDb(),
): Promise<MessageRow> {
  const at = nextStamp();
  const [row] = await db
    .insert(assistantMessages)
    .values({
      orgId: thread.orgId,
      threadId: thread.id,
      role: message.role,
      content: message.content,
      toolCalls: message.toolCalls?.length ? message.toolCalls : null,
      toolCallId: message.toolCallId ?? null,
      model: message.model ?? null,
      promptTokens: message.promptTokens ?? null,
      completionTokens: message.completionTokens ?? null,
      createdAt: at,
    })
    .returning();
  const update: Partial<ThreadRow> = { updatedAt: at };
  if (!thread.title && message.role === 'user') update.title = message.content.slice(0, 80);
  await db.update(assistantThreads).set(update).where(eq(assistantThreads.id, thread.id));
  return row!;
}

async function threadRows(threadId: string, orgId: string, db: Db) {
  const [messages, actions] = await Promise.all([
    db
      .select()
      .from(assistantMessages)
      .where(and(eq(assistantMessages.threadId, threadId), eq(assistantMessages.orgId, orgId)))
      .orderBy(asc(assistantMessages.createdAt), asc(assistantMessages.id)),
    db
      .select()
      .from(assistantActions)
      .where(and(eq(assistantActions.threadId, threadId), eq(assistantActions.orgId, orgId)))
      .orderBy(asc(assistantActions.createdAt), asc(assistantActions.id)),
  ]);
  return { messages, actions };
}

const HISTORY_ROWS = 40;

/** What the model is told an action's state is now (it may have been confirmed or cancelled since). */
function actionToolContent(action: ActionRow): string {
  const base = { actionId: action.id, summary: action.summary, status: action.status };
  switch (action.status) {
    case 'proposed':
      return toolMessage(action.tool, {
        ...base,
        note: 'Shown to the teacher as a card with Do it / Change / Cancel. Nothing has changed yet. Do not propose it again.',
      });
    case 'confirmed':
      return toolMessage(action.tool, { ...base, note: 'The teacher confirmed it; it is running.' });
    case 'done':
      return toolMessage(action.tool, { ...base, data: action.result });
    case 'cancelled':
      return toolMessage(action.tool, { ...base, note: 'The teacher cancelled it. Nothing changed.' });
    case 'failed':
      return toolMessage(action.tool, { ...base, error: action.error ?? 'It could not be done.' });
  }
}

/**
 * The conversation as model messages: the latest rows, starting at a user turn, with every tool call answered (an
 * interrupted turn gets a "not run" result) and action results reflecting their current status. App events (stored
 * as `system` rows) become clearly-marked user messages so every provider accepts them.
 */
export async function modelHistory(thread: ThreadRow, db: Db = getDb()): Promise<AiMessage[]> {
  const { messages, actions } = await threadRows(thread.id, thread.orgId, db);
  // Keyed by assistant message + call id: providers (and the fake) may reuse call ids across turns.
  const byCall = new Map(
    actions.filter((a) => a.toolCallId && a.messageId).map((a) => [`${a.messageId}:${a.toolCallId}`, a]),
  );
  let rows = messages.slice(-HISTORY_ROWS);
  const start = rows.findIndex((m) => m.role === 'user' || m.role === 'system');
  rows = start === -1 ? [] : rows.slice(start);

  const out: AiMessage[] = [];
  for (let i = 0; i < rows.length; i++) {
    const m = rows[i]!;
    if (m.role === 'user' || m.role === 'system') {
      out.push({ role: 'user', content: m.content });
    } else if (m.role === 'assistant') {
      const calls = m.toolCalls ?? [];
      out.push(
        calls.length
          ? { role: 'assistant', content: m.content, toolCalls: calls }
          : { role: 'assistant', content: m.content },
      );
      const answered = new Set<string>();
      while (rows[i + 1]?.role === 'tool') {
        const t = rows[++i]!;
        if (!t.toolCallId || answered.has(t.toolCallId)) continue;
        answered.add(t.toolCallId);
        const action = byCall.get(`${m.id}:${t.toolCallId}`);
        out.push({
          role: 'tool',
          toolCallId: t.toolCallId,
          content: action ? actionToolContent(action) : t.content,
        });
      }
      for (const call of calls) {
        if (answered.has(call.id)) continue;
        out.push({
          role: 'tool',
          toolCallId: call.id,
          content: toolMessage(call.name, { error: 'This step did not run (the reply was interrupted).' }),
        });
      }
    }
    // Stray tool rows (without their assistant message) are dropped.
  }
  return out;
}

/** The thread as the chat UI shows it: user bubbles and assistant bubbles (one per turn) with their action cards. */
export async function threadView(
  ctx: TeacherContext,
  thread: ThreadRow,
  db: Db = getDb(),
): Promise<ThreadView> {
  const { messages, actions } = await threadRows(thread.id, ctx.orgId, db);
  const views = await actionViews(ctx, actions, db);
  const byMessage = new Map<string, typeof views>();
  for (const view of views) {
    if (!view.messageId) continue;
    byMessage.set(view.messageId, [...(byMessage.get(view.messageId) ?? []), view]);
  }
  const out: ChatMessage[] = [];
  let bot: ChatMessage | null = null;
  for (const m of messages) {
    if (m.role === 'user') {
      bot = null;
      out.push({
        id: m.id,
        role: 'user',
        text: m.content,
        actions: [],
        tools: [],
        createdAt: m.createdAt.toISOString(),
      });
    } else if (m.role === 'assistant') {
      if (!bot) {
        bot = {
          id: m.id,
          role: 'assistant',
          text: '',
          actions: [],
          tools: [],
          createdAt: m.createdAt.toISOString(),
        };
        out.push(bot);
      }
      if (m.content.trim()) bot.text = bot.text ? `${bot.text}\n\n${m.content}` : m.content;
      bot.actions.push(...(byMessage.get(m.id) ?? []));
    } else if (m.role === 'system') {
      // App events (an action was confirmed) start a new assistant bubble for the follow-up.
      bot = null;
    }
  }
  return { id: thread.id, messages: out.filter((m) => m.role === 'user' || m.text || m.actions.length) };
}

export async function getThreadView(ctx: TeacherContext, db: Db = getDb()): Promise<ThreadView | null> {
  const thread = await currentThread(ctx, db);
  return thread ? threadView(ctx, thread, db) : null;
}

/** "Clear history": archives the teacher's open threads in this workspace (kept for audit, never shown again). */
export async function archiveThreads(ctx: TeacherContext, db: Db = getDb()): Promise<{ archived: number }> {
  const rows = await db
    .update(assistantThreads)
    .set({ archivedAt: new Date() })
    .where(
      and(
        eq(assistantThreads.orgId, ctx.orgId),
        eq(assistantThreads.userId, ctx.userId),
        isNull(assistantThreads.archivedAt),
      ),
    )
    .returning({ id: assistantThreads.id });
  return { archived: rows.length };
}

/** How many turns (messages and app events) this teacher started since `since`, across workspaces (rate limits). */
export async function turnsSince(ctx: TeacherContext, since: Date, db: Db = getDb()): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(assistantMessages)
    .innerJoin(assistantThreads, eq(assistantThreads.id, assistantMessages.threadId))
    .where(
      and(
        eq(assistantThreads.userId, ctx.userId),
        inArray(assistantMessages.role, ['user', 'system']),
        gte(assistantMessages.createdAt, since),
      ),
    );
  return row?.n ?? 0;
}
