'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
} from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { Check, RotateCcw, SendHorizontal, Sparkles, X } from 'lucide-react';
import {
  Alert,
  Button,
  Chip,
  DialogClose,
  IconButton,
  InfoTip,
  Markdown,
  Spinner,
  Textarea,
  cn,
  toast,
  useIsPhone,
} from '@/components/ui';
import { useAction } from '@/lib/actions/use-action';
import { cancelAssistantAction, clearAssistantHistoryAction, confirmAssistantAction } from '../actions';
import { safeAssistantMarkdown } from '../lib/links';
import { pageContextFrom } from '../lib/page-context';
import { suggestionsFor, welcomeExamples } from '../lib/suggestions';
import type { ActionView, ChatMessage } from '../lib/types';
import { MESSAGE_MAX } from '../schemas';
import { ActionCard, PlanCard, type ActionHandlers } from './action-card';
import { chatStoreFor, useChatState } from './chat-store';

export interface AssistantChatProps {
  /** `<userId>:<orgId>`: one conversation per teacher per workspace. */
  scopeKey: string;
  teacherName: string;
  features: string[];
  tierLabel: string;
  batchName: string | null;
}

function Mark({ small }: { small?: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        'grid shrink-0 place-items-center bg-accent-soft text-accent-ink',
        small ? 'size-[26px] rounded-sm' : 'size-8 rounded-md',
      )}
    >
      <Sparkles className={small ? 'size-[15px]' : 'size-[18px]'} />
    </span>
  );
}

function ExampleButton({ text, onAsk }: { text: string; onAsk: (text: string) => void }) {
  return (
    <button
      type="button"
      onClick={() => onAsk(text)}
      className="rounded-full border border-line-strong bg-surface px-2.5 py-1 text-left text-[0.78rem] leading-snug text-ink transition-colors duration-(--motion-fast) hover:border-accent hover:text-accent-ink focus-visible:focus-ring max-md:min-h-8"
    >
      {text}
    </button>
  );
}

function Typing() {
  return (
    <span className="inline-flex items-center gap-1 py-1" role="status" aria-label="Thinking">
      {[0, 150, 300].map((delay) => (
        <i
          key={delay}
          className="size-1.5 animate-pulse rounded-full bg-ink-3"
          style={{ animationDelay: `${delay}ms` }}
        />
      ))}
    </span>
  );
}

export function BotBubble({
  message,
  streaming,
  handlers,
  onDoAll,
  onCancelAll,
  onRetry,
}: {
  message: ChatMessage;
  streaming: boolean;
  handlers: ActionHandlers;
  onDoAll: (actions: ActionView[]) => void;
  onCancelAll: (actions: ActionView[]) => void;
  onRetry: (() => void) | null;
}) {
  const running = message.tools.filter((t) => t.status === 'running');
  const showTyping =
    streaming && !message.text && !running.length && !message.actions.length && !message.error;
  return (
    <div className="flex items-start gap-2" data-role="assistant">
      <Mark small />
      <div className="min-w-0 flex-1 rounded-[4px_14px_14px_14px] border border-line bg-surface px-3 py-2.5 text-small break-words">
        {message.tools.length > 0 && (
          <ul className="mb-1.5 grid gap-1" aria-label="What I checked">
            {message.tools.map((t) => (
              <li key={t.id} className="flex items-center gap-1.5 text-caption text-ink-3">
                {t.status === 'running' ? (
                  <Spinner size="sm" label={null} />
                ) : t.status === 'error' ? (
                  <X aria-hidden className="size-3" />
                ) : (
                  <Check aria-hidden className="size-3" />
                )}
                {t.label}
                {t.status === 'running' ? '…' : t.status === 'error' ? ' (failed)' : ''}
              </li>
            ))}
          </ul>
        )}
        {message.text.trim() && (
          <Markdown className="gap-2 text-small leading-normal [&_table]:text-caption">
            {safeAssistantMarkdown(message.text)}
          </Markdown>
        )}
        {showTyping && <Typing />}
        {message.actions.length > 1 ? (
          <PlanCard
            actions={message.actions}
            handlers={handlers}
            onDoAll={() => onDoAll(message.actions)}
            onCancelAll={() => onCancelAll(message.actions)}
          />
        ) : (
          message.actions.map((a) => <ActionCard key={a.id} action={a} handlers={handlers} />)
        )}
        {message.error && (
          <Alert
            className="mt-2"
            tone={
              message.error.code === 'LIMIT_REACHED' || message.error.code === 'RATE_LIMITED'
                ? 'warning'
                : 'danger'
            }
            title={message.error.code === 'LIMIT_REACHED' ? 'AI budget used up' : undefined}
            action={
              onRetry && message.error.code !== 'LIMIT_REACHED' ? (
                <Button size="sm" onClick={onRetry}>
                  Try again
                </Button>
              ) : undefined
            }
          >
            {message.error.message}
          </Alert>
        )}
      </div>
    </div>
  );
}

/** The conversation inside the assistant launcher: hello, messages, confirm cards, page chips and the composer. */
export function AssistantChat({ scopeKey, teacherName, features, tierLabel, batchName }: AssistantChatProps) {
  const store = useMemo(() => chatStoreFor(scopeKey), [scopeKey]);
  const state = useChatState(store);
  const router = useRouter();
  const pathname = usePathname();
  const phone = useIsPhone();
  const page = useMemo(() => pageContextFrom(pathname ?? '/teach'), [pathname]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const logRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    void store.load();
  }, [store]);

  // Keep the newest message in view.
  const last = state.messages[state.messages.length - 1];
  useEffect(() => {
    const log = logRef.current;
    if (!log) return;
    log.scrollTop = log.scrollHeight;
    // Again after layout settles (markdown, cards and fonts can grow the log after the first paint).
    const frame = requestAnimationFrame(() => {
      log.scrollTop = log.scrollHeight;
    });
    return () => cancelAnimationFrame(frame);
  }, [state.messages.length, last?.text, last?.actions.length, last?.tools.length, state.status]);

  const ask = useCallback(
    (text: string) => {
      const message = text.trim();
      if (!message || state.streaming) return;
      void store.send({ message, page });
      if (!phone) inputRef.current?.focus();
    },
    [store, page, state.streaming, phone],
  );

  const submit = () => {
    if (!draft.trim() || state.streaming) return;
    const text = draft;
    setDraft('');
    ask(text);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    }
  };

  /** In-app links open with the router; on a phone the sheet closes so the page is visible. */
  const open = useCallback(
    (href: string) => {
      router.push(href);
      if (phone) closeRef.current?.click();
    },
    [router, phone],
  );
  const onLogClick = (e: MouseEvent<HTMLDivElement>) => {
    const anchor = (e.target as HTMLElement).closest('a');
    const href = anchor?.getAttribute('href');
    if (anchor && href?.startsWith('/') && !e.metaKey && !e.ctrlKey && !e.shiftKey) {
      e.preventDefault();
      open(href);
    }
  };

  const setBusyFor = (id: string, on: boolean) =>
    setBusy((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  const confirm = useAction(confirmAssistantAction, { silent: true });
  const cancel = useAction(cancelAssistantAction);
  const clear = useAction(clearAssistantHistoryAction, {
    onSuccess: () => {
      store.reset();
      toast.success('Started a new chat');
    },
  });

  /** Runs one action; returns whether it was done. */
  const runAction = async (action: ActionView): Promise<boolean> => {
    setBusyFor(action.id, true);
    store.updateAction({ ...action, status: 'confirmed' });
    const res = await confirm.execute({ actionId: action.id });
    setBusyFor(action.id, false);
    if (res.ok) {
      store.updateAction(res.data);
      return true;
    }
    if (
      res.error.code === 'VALIDATION' ||
      res.error.code === 'FEATURE_DISABLED' ||
      res.error.code === 'CONFLICT'
    ) {
      // Nothing ran: the card stays open with the reason, so the teacher can Change it and try again.
      store.updateAction({ ...action, status: 'proposed', error: res.error.message });
      toast.error(
        res.error.code === 'FEATURE_DISABLED'
          ? `${res.error.message} Turn it on in Settings → Features to do this.`
          : res.error.message,
      );
      return false;
    }
    store.updateAction({ ...action, status: 'failed', error: res.error.message });
    toast.error(res.error.message);
    return false;
  };

  /** After the last open step of an answer is done, the assistant follows up (what was done, what next). */
  const followUp = (actionId: string, siblings: ActionView[]) => {
    const stillOpen = siblings.some((a) => a.status === 'proposed' && a.id !== actionId);
    if (!stillOpen) void store.send({ resumeActionId: actionId, page });
  };

  const handlers: ActionHandlers = {
    busy,
    onOpen: open,
    onSaved: (view) => {
      store.updateAction(view);
      toast.success('Changes saved');
    },
    onCancel: async (action) => {
      const res = await cancel.execute({ actionId: action.id });
      if (res.ok) store.updateAction(res.data);
    },
    onDo: async (action) => {
      const siblings = state.messages.find((m) => m.actions.some((a) => a.id === action.id))?.actions ?? [
        action,
      ];
      if (await runAction(action)) {
        toast.success('Done');
        followUp(action.id, siblings);
      }
    },
  };

  const doAll = async (actions: ActionView[]) => {
    let lastDone: string | null = null;
    for (const a of actions.filter((x) => x.status === 'proposed')) {
      if (await runAction(a)) lastDone = a.id;
      else break;
    }
    if (lastDone) {
      toast.success('Plan steps done');
      void store.send({ resumeActionId: lastDone, page });
    }
  };
  const cancelAll = async (actions: ActionView[]) => {
    for (const a of actions.filter((x) => x.status === 'proposed')) {
      const res = await cancel.execute({ actionId: a.id });
      if (res.ok) store.updateAction(res.data);
    }
  };

  const chips = suggestionsFor(page.page, features, batchName);
  const examples = welcomeExamples(features, batchName);
  const firstName = teacherName.split(' ')[0] || teacherName;
  const lastUser = [...state.messages].reverse().find((m) => m.role === 'user');

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-slot="assistant-chat">
      <DialogClose ref={closeRef} className="hidden" tabIndex={-1} aria-hidden />
      <div className="flex items-center gap-1.5 border-b border-line bg-surface px-3.5 py-1.5 text-caption text-ink-3">
        <span>Uses {tierLabel} AI</span>
        <InfoTip label="About the assistant">
          Answers come from your {tierLabel} AI model and use only the features you have turned on. It never
          changes anything until you press Do it.
        </InfoTip>
        <span className="ml-auto" />
        <IconButton
          label="Start a new chat"
          icon={<RotateCcw />}
          size="sm"
          loading={clear.isPending}
          disabled={state.streaming || state.messages.length === 0}
          onClick={() => void clear.execute(undefined)}
        />
      </div>

      <div
        ref={logRef}
        role="log"
        aria-live="polite"
        aria-relevant="additions"
        aria-label="Conversation"
        onClick={onLogClick}
        className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain bg-bg p-3.5"
      >
        {state.status === 'loading' && state.messages.length === 0 && (
          <div className="grid place-items-center py-8">
            <Spinner label="Loading your conversation" />
          </div>
        )}
        {state.status === 'error' && (
          <Alert
            tone="danger"
            action={
              <Button size="sm" onClick={() => void store.load(true)}>
                Try again
              </Button>
            }
          >
            Your conversation didn’t load.
          </Alert>
        )}
        {state.status !== 'loading' && state.messages.length === 0 && (
          <div className="flex items-start gap-2" data-role="assistant">
            <Mark small />
            <div className="min-w-0 flex-1 rounded-[4px_14px_14px_14px] border border-line bg-surface px-3 py-2.5 text-small">
              <p>
                Hi {firstName}. I work on your classes, students and content. I always check with you before I
                change anything.
              </p>
              <div className="mt-2 grid gap-1.5">
                {examples.map((g) => (
                  <div key={g.label} className="grid gap-1.5">
                    <b className="mt-1 font-display text-[0.72rem] tracking-wide text-ink-3 uppercase">
                      {g.label}
                    </b>
                    <div className="flex flex-wrap gap-1.5">
                      {g.examples.map((q) => (
                        <ExampleButton key={q} text={q} onAsk={ask} />
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
        {state.messages.map((m, i) =>
          m.role === 'user' ? (
            <div key={m.id} className="flex justify-end" data-role="user">
              <p className="max-w-[85%] rounded-[14px_14px_4px_14px] bg-accent px-3 py-2 text-small break-words whitespace-pre-wrap text-accent-contrast">
                {m.text}
              </p>
            </div>
          ) : (
            <BotBubble
              key={m.id}
              message={m}
              streaming={state.streaming && i === state.messages.length - 1}
              handlers={handlers}
              onDoAll={(a) => void doAll(a)}
              onCancelAll={(a) => void cancelAll(a)}
              onRetry={
                i === state.messages.length - 1 && lastUser && !state.streaming
                  ? () => void store.send({ message: lastUser.text, page })
                  : null
              }
            />
          ),
        )}
      </div>

      <div className="grid gap-2 border-t border-line bg-surface px-2.5 pt-2 pb-2.5">
        {chips.length > 0 && (
          <div
            className="-mx-2.5 flex gap-1.5 overflow-x-auto px-2.5 pb-px [scrollbar-width:none]"
            aria-label="Suggestions"
            role="group"
          >
            {chips.map((q) => (
              <Chip key={q} onClick={() => ask(q)} disabled={state.streaming} className="shrink-0">
                {q}
              </Chip>
            ))}
          </div>
        )}
        <form
          className="flex items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <div className="min-w-0 flex-1">
            <Textarea
              ref={inputRef}
              autoFocus={!phone}
              aria-label="Message the assistant"
              placeholder="Ask or tell me what to do…"
              minRows={1}
              maxRows={5}
              maxLength={MESSAGE_MAX}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={onKeyDown}
              className="min-h-[42px] resize-none"
            />
          </div>
          {state.streaming ? (
            <IconButton
              label="Stop"
              icon={<X />}
              variant="secondary"
              className="h-[42px] w-[46px]"
              onClick={() => store.stop()}
            />
          ) : (
            <Button
              type="submit"
              variant="primary"
              aria-label="Send"
              className="h-[42px] w-[46px] px-0"
              disabled={!draft.trim()}
            >
              <SendHorizontal aria-hidden />
            </Button>
          )}
        </form>
      </div>
    </div>
  );
}
