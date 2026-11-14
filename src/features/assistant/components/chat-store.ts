'use client';

import { useSyncExternalStore } from 'react';
import type { PublicError } from '@/lib/errors';
import type { PageContext } from '../lib/page-context';
import { createSSEParser } from '../lib/sse';
import type { ActionView, AssistantStreamEvent, ChatError, ChatMessage, ThreadView } from '../lib/types';

/**
 * Client state of the assistant chat. Lives outside React so the conversation survives closing the panel (the
 * dialog unmounts its content) and moving between pages. One store per teacher + workspace.
 */
export interface ChatState {
  status: 'idle' | 'loading' | 'ready' | 'error';
  threadId: string | null;
  messages: ChatMessage[];
  streaming: boolean;
}

type Listener = () => void;

const INITIAL: ChatState = { status: 'idle', threadId: null, messages: [], streaming: false };

let tempCounter = 0;
const tempId = (p: string) => `${p}_tmp${Date.now().toString(36)}${(tempCounter++).toString(36)}`;

export const FRIENDLY_ERRORS: Record<string, string> = {
  RATE_LIMITED: 'You’re sending messages quickly. Wait a minute, then try again.',
  FEATURE_DISABLED: 'The assistant isn’t turned on for this workspace any more.',
  UNAUTHENTICATED: 'Your session ended. Sign in again to keep chatting.',
  EXTERNAL_SERVICE: 'The AI service didn’t answer. Try again in a moment.',
  INTERNAL: 'Something went wrong on our side, so nothing was changed. Try again.',
};

export function friendlyError(error: ChatError): ChatError {
  if (error.code === 'LIMIT_REACHED') return error;
  const message = FRIENDLY_ERRORS[error.code];
  return message ? { code: error.code, message } : error;
}

export class ChatStore {
  private state: ChatState = INITIAL;
  private listeners = new Set<Listener>();
  private abort: AbortController | null = null;
  /** Bumped by every send and reset, so a slow initial load never overwrites newer messages. */
  private turns = 0;

  subscribe = (listener: Listener) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = () => this.state;

  private set(patch: Partial<ChatState>) {
    this.state = { ...this.state, ...patch };
    for (const l of this.listeners) l();
  }

  private patchMessage(id: string, update: (m: ChatMessage) => ChatMessage) {
    this.set({ messages: this.state.messages.map((m) => (m.id === id ? update(m) : m)) });
  }

  /** Loads the open conversation once (on first open of the panel). */
  async load(force = false): Promise<void> {
    if (!force && (this.state.status === 'loading' || this.state.status === 'ready')) return;
    this.set({ status: 'loading' });
    const turns = this.turns;
    try {
      const res = await fetch('/api/assistant/thread', { cache: 'no-store' });
      const body = (await res.json()) as { ok: boolean; data?: { thread: ThreadView | null } };
      if (!res.ok || !body.ok) throw new Error('load failed');
      const thread = body.data?.thread ?? null;
      // A message sent (or a reset) while loading wins over the stale server copy.
      if (this.turns !== turns) return this.set({ status: 'ready' });
      this.set({ status: 'ready', threadId: thread?.id ?? null, messages: thread?.messages ?? [] });
    } catch {
      this.set({ status: this.turns !== turns ? 'ready' : 'error' });
    }
  }

  updateAction(view: ActionView) {
    this.set({
      messages: this.state.messages.map((m) =>
        m.actions.some((a) => a.id === view.id)
          ? { ...m, actions: m.actions.map((a) => (a.id === view.id ? view : a)) }
          : m,
      ),
    });
  }

  reset() {
    this.turns += 1;
    this.abort?.abort();
    this.set({ ...INITIAL, status: 'ready' });
  }

  stop() {
    this.abort?.abort();
  }

  /** Sends a typed message (or continues after Do it with `resumeActionId`) and streams the answer in. */
  async send(input: { message?: string; resumeActionId?: string; page: PageContext | null }): Promise<void> {
    if (this.state.streaming) return;
    this.turns += 1;
    const now = new Date().toISOString();
    const bot: ChatMessage = {
      id: tempId('bot'),
      role: 'assistant',
      text: '',
      actions: [],
      tools: [],
      createdAt: now,
    };
    const added: ChatMessage[] = input.message
      ? [{ id: tempId('me'), role: 'user', text: input.message, actions: [], tools: [], createdAt: now }, bot]
      : [bot];
    this.set({ messages: [...this.state.messages, ...added], streaming: true });
    const controller = new AbortController();
    this.abort = controller;

    const fail = (error: ChatError) =>
      this.patchMessage(bot.id, (m) => ({ ...m, error: friendlyError(error) }));
    try {
      const res = await fetch('/api/assistant/stream', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          ...(this.state.threadId ? { threadId: this.state.threadId } : {}),
          ...(input.message ? { message: input.message } : {}),
          ...(input.resumeActionId ? { resumeActionId: input.resumeActionId } : {}),
          page: input.page,
        }),
        signal: controller.signal,
      });
      const type = res.headers.get('content-type') ?? '';
      if (!res.ok || !type.includes('text/event-stream') || !res.body) {
        let error: ChatError = { code: 'INTERNAL', message: FRIENDLY_ERRORS.INTERNAL! };
        try {
          const body = (await res.json()) as { error?: PublicError };
          if (body.error) error = { code: body.error.code, message: body.error.message };
        } catch {
          // keep the generic message
        }
        if (error.code === 'NOT_FOUND') this.set({ threadId: null });
        fail(error);
        return;
      }
      const parser = createSSEParser((event) => this.onEvent(bot.id, event));
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        parser.feed(value);
      }
      parser.end();
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) {
        fail({
          code: 'EXTERNAL_SERVICE',
          message: 'The connection dropped. Check your internet and try again.',
        });
      }
    } finally {
      if (this.abort === controller) this.abort = null;
      this.patchMessage(bot.id, (m) => ({
        ...m,
        tools: m.tools.map((t) => (t.status === 'running' ? { ...t, status: 'done' } : t)),
      }));
      const final = this.state.messages.find((m) => m.id === bot.id);
      const empty = final && !final.text.trim() && !final.actions.length && !final.error;
      this.set({
        streaming: false,
        ...(empty ? { messages: this.state.messages.filter((m) => m.id !== bot.id) } : {}),
      });
    }
  }

  private onEvent(botId: string, event: AssistantStreamEvent) {
    switch (event.type) {
      case 'thread':
        this.set({ threadId: event.threadId });
        break;
      case 'text':
        this.patchMessage(botId, (m) => ({ ...m, text: m.text + event.delta }));
        break;
      case 'tool':
        this.patchMessage(botId, (m) => {
          const exists = m.tools.some((t) => t.id === event.callId);
          const tool = { id: event.callId, label: event.label, status: event.status };
          return {
            ...m,
            tools: exists ? m.tools.map((t) => (t.id === event.callId ? tool : t)) : [...m.tools, tool],
          };
        });
        break;
      case 'action':
        this.patchMessage(botId, (m) => ({ ...m, actions: [...m.actions, event.action] }));
        break;
      case 'error':
        this.patchMessage(botId, (m) => ({
          ...m,
          error: friendlyError({ code: event.code, message: event.message }),
        }));
        break;
      case 'done':
        break;
    }
  }
}

const stores = new Map<string, ChatStore>();

export function chatStoreFor(key: string): ChatStore {
  let store = stores.get(key);
  if (!store) {
    store = new ChatStore();
    stores.set(key, store);
  }
  return store;
}

export function useChatState(store: ChatStore): ChatState {
  return useSyncExternalStore(store.subscribe, store.getSnapshot, () => INITIAL);
}
