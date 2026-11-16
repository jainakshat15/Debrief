'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Archive, MessageSquare, Plus } from 'lucide-react';
import { Button, Chip, SearchInput, cn, useIsHandheld } from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useAction } from '@/lib/actions/use-action';
import type { ConversationKind } from '@/db/schema';
import { markReadAction } from '../actions';
import type { ConversationDetail, ConversationSummary, MessageView } from '../server/conversations';
import type { NewMessageOptions } from '../server/conversations';
import type { PollResult } from '../server/poll';
import { KIND_LABEL, KIND_TIP, msgDayLabel, msgWhen } from '../format';
import { ChatIcon, type MessengerAs } from './chat-icon';
import { ChatInfo } from './chat-info';
import { ConversationPane } from './conversation-pane';
import { NewMessageDialog } from './new-message-dialog';
import { useVisiblePoll } from './use-visible-poll';


export interface MessengerProps {
  as: MessengerAs;
  timeZone: string;
  initial: PollResult;
  initialConversationId: string | null;
  options: NewMessageOptions;
  /** Shown when no chat is open. */
  emptyHint: string;
}

type Filter = 'all' | 'unread' | ConversationKind;

const POLL_MS = 4000;

const FILTERS = (as: MessengerAs): { value: Filter; label: string }[] => [
  { value: 'all', label: 'All' },
  { value: 'unread', label: 'Unread' },
  { value: 'direct', label: as === 'teacher' ? 'Students' : 'Teachers' },
  { value: 'batch', label: 'Batches' },
  { value: 'class', label: 'Classes' },
  { value: 'group', label: 'Groups' },
];

/** Two-pane messenger (list + conversation, optional details drawer) shared by /teach and /learn. */
export function Messenger({ as, timeZone, initial, initialConversationId, options, emptyHint }: MessengerProps) {
  const handheld = useIsHandheld();
  const [conversations, setConversations] = useState<ConversationSummary[]>(initial.conversations);
  const [selectedId, setSelectedId] = useState<string | null>(initialConversationId);
  const [detail, setDetail] = useState<ConversationDetail | null>(initial.conversation);
  const [messages, setMessages] = useState<MessageView[]>(initial.messages);
  const [loadingChat, setLoadingChat] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [newOpen, setNewOpen] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const selectedRef = useRef(selectedId);
  const markRead = useAction(markReadAction, { silent: true });

  useEffect(() => {
    selectedRef.current = selectedId;
  }, [selectedId]);

  const setUrl = useCallback((id: string | null) => {
    const url = new URL(window.location.href);
    if (id) url.searchParams.set('c', id);
    else url.searchParams.delete('c');
    window.history.replaceState(window.history.state, '', url.toString());
  }, []);

  const fetchPoll = useCallback(
    async (conversationId: string | null, after?: string): Promise<PollResult> => {
      const params = new URLSearchParams({ as });
      if (conversationId) {
        params.set('c', conversationId);
        params.set('read', document.visibilityState === 'visible' ? '1' : '0');
      }
      if (after) params.set('after', after);
      const res = await fetch(`/api/messaging/poll?${params.toString()}`, { cache: 'no-store' });
      const body: unknown = await res.json().catch(() => null);
      if (!res.ok || !isOkEnvelope(body)) {
        throw new Error(errorMessageOf(body) ?? "Couldn't load messages. Check your connection.");
      }
      return body.data as PollResult;
    },
    [as],
  );

  const openChat = useCallback(
    async (id: string | null) => {
      setSelectedId(id);
      setUrl(id);
      setInfoOpen(false);
      setChatError(null);
      if (!id) {
        setDetail(null);
        setMessages([]);
        return;
      }
      setLoadingChat(true);
      try {
        const data = await fetchPoll(id);
        if (selectedRef.current !== id) return;
        setDetail(data.conversation);
        setMessages(data.messages);
        setConversations(data.conversations);
      } catch (error) {
        setChatError(error instanceof Error ? error.message : "Couldn't open this chat.");
        setDetail(null);
        setMessages([]);
      } finally {
        setLoadingChat(false);
      }
    },
    [fetchPoll, setUrl],
  );

  // Mark the initially opened chat read once the page is visible.
  useEffect(() => {
    if (initialConversationId && initial.conversation) {
      void markRead.execute({ as, conversationId: initialConversationId });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once on mount
  }, []);

  useVisiblePoll(async () => {
    const id = selectedRef.current;
    const last = messages.at(-1)?.createdAt;
    const data = await fetchPoll(id, id ? last : undefined);
    setNow(new Date());
    setConversations(data.conversations);
    if (id && selectedRef.current === id) {
      if (data.conversation) setDetail(data.conversation);
      if (data.messages.length) setMessages((prev) => mergeMessages(prev, data.messages));
    }
  }, POLL_MS);

  const refreshChat = useCallback(async () => {
    const id = selectedRef.current;
    if (!id) return;
    try {
      const data = await fetchPoll(id, messages.at(-1)?.createdAt);
      if (selectedRef.current !== id) return;
      if (data.conversation) setDetail(data.conversation);
      if (data.messages.length) setMessages((prev) => mergeMessages(prev, data.messages));
    } catch {
      // The next poll retries.
    }
  }, [fetchPoll, messages]);

  const refreshList = useCallback(async () => {
    try {
      const data = await fetchPoll(null);
      setConversations(data.conversations);
    } catch {
      // The next poll retries.
    }
  }, [fetchPoll]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return conversations.filter(
      (c) =>
        (showArchived ? c.archived : !c.archived) &&
        (filter === 'all' || (filter === 'unread' ? c.unread > 0 : c.kind === filter)) &&
        (!q || c.searchText.includes(q)),
    );
  }, [conversations, filter, query, showArchived]);
  const archivedCount = conversations.filter((c) => c.archived).length;
  const showOrg = new Set(conversations.map((c) => c.orgId)).size > 1;

  const hasChat = Boolean(selectedId);
  const showList = !handheld || !hasChat;
  const showConv = !handheld || hasChat;
  const showInfo = hasChat && infoOpen && detail !== null;

  return (
    <div
      data-slot="messenger"
      className={cn(
        'relative grid w-full min-w-0 overflow-hidden rounded-md border border-line bg-surface',
        'h-[calc(100dvh-140px)] min-h-[520px] max-md:h-[calc(100dvh-var(--topbar-h)-var(--mob-bottom)-40px)] max-md:min-h-[400px]',
        showInfo
          ? 'md:grid-cols-[minmax(260px,320px)_minmax(0,1fr)_300px]'
          : 'md:grid-cols-[minmax(260px,340px)_minmax(0,1fr)]',
      )}
    >
      {showList && (
        <aside aria-label="Chats" className="flex min-h-0 min-w-0 flex-col md:border-r md:border-line">
          <div className="flex items-center justify-between gap-2.5 px-4 pt-4 pb-2.5 max-sm:px-3">
            <h1 className="font-display text-h2 text-ink">Messages</h1>
            <Button variant="primary" size="sm" iconLeft={<Plus aria-hidden />} onClick={() => setNewOpen(true)}>
              New message
            </Button>
          </div>
          <div className="px-4 pb-2.5 max-sm:px-3">
            <SearchInput
              value={query}
              onValueChange={setQuery}
              placeholder="Search chats and messages"
              label="Search chats"
            />
          </div>
          <div
            role="group"
            aria-label="Filter chats"
            className="flex flex-none gap-1.5 overflow-x-auto px-4 pb-2.5 [scrollbar-width:none] max-sm:px-3"
          >
            {FILTERS(as).map((f) => (
              <Chip
                key={f.value}
                selected={filter === f.value}
                onClick={() => {
                  setFilter(f.value);
                  setShowArchived(false);
                }}
              >
                {f.label}
              </Chip>
            ))}
          </div>
          {showArchived && (
            <div className="px-3 pb-2">
              <Button variant="ghost" size="sm" iconLeft={<ArrowLeft aria-hidden />} onClick={() => setShowArchived(false)}>
                Back to chats
              </Button>
            </div>
          )}
          <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
            {visible.length === 0 ? (
              <p className="px-2 py-4.5 text-center text-small text-ink-3">
                {query.trim()
                  ? `No chats match “${query.trim()}”.`
                  : showArchived
                    ? 'No archived chats.'
                    : filter === 'unread'
                      ? 'You’re all caught up.'
                      : conversations.length === 0
                        ? as === 'teacher'
                          ? 'No chats yet. Start one with New message.'
                          : 'No chats yet. Message your teacher with New message.'
                        : 'No chats here yet.'}
              </p>
            ) : (
              <ul role="list" className="grid gap-0.5">
                {visible.map((c) => (
                  <li key={c.id}>
                    <ChatRow
                      c={c}
                      selected={c.id === selectedId}
                      timeZone={timeZone}
                      now={now}
                      showOrg={showOrg}
                      onOpen={() => void openChat(c.id)}
                    />
                  </li>
                ))}
              </ul>
            )}
          </div>
          {!showArchived && archivedCount > 0 && (
            <div className="px-3 pb-2.5">
              <Button variant="ghost" size="sm" iconLeft={<Archive aria-hidden />} onClick={() => setShowArchived(true)}>
                Archived chats ({archivedCount})
              </Button>
            </div>
          )}
        </aside>
      )}

      {showConv && (
        <section aria-label="Conversation" className="flex min-h-0 min-w-0 flex-col">
          {hasChat ? (
            <ConversationPane
              as={as}
              timeZone={timeZone}
              now={now}
              detail={detail}
              messages={messages}
              loading={loadingChat}
              error={chatError}
              infoOpen={infoOpen}
              onToggleInfo={() => setInfoOpen((v) => !v)}
              onBack={() => void openChat(null)}
              onRefresh={() => void refreshChat()}
              onRetry={() => void openChat(selectedId)}
              onSent={(m) => {
                setMessages((prev) => mergeMessages(prev, [m]));
                void refreshList();
              }}
              onDeleted={(id) =>
                setMessages((prev) =>
                  prev.map((m) => (m.id === id ? { ...m, deleted: true, body: '', attachments: [], canDelete: false } : m)),
                )
              }
            />
          ) : (
            <div className="m-auto grid max-w-sm justify-items-center gap-2 p-6 text-center">
              <span aria-hidden className="grid size-12 place-items-center rounded-full bg-surface-2 text-ink-3">
                <MessageSquare className="size-6" />
              </span>
              <p className="font-semibold text-ink">Pick a chat</p>
              <p className="text-small text-ink-2">{emptyHint}</p>
              <Button size="sm" iconLeft={<Plus aria-hidden />} onClick={() => setNewOpen(true)}>
                New message
              </Button>
            </div>
          )}
        </section>
      )}

      {showInfo && detail && (
        <aside
          aria-label="Chat details"
          className="flex min-h-0 flex-col bg-surface max-md:absolute max-md:inset-0 max-md:z-(--z-sticky) md:border-l md:border-line"
        >
          <ChatInfo
            as={as}
            detail={detail}
            options={options}
            timeZone={timeZone}
            onClose={() => setInfoOpen(false)}
            onChanged={async (patch) => {
              if (patch?.archived) {
                await openChat(null);
              } else if (selectedId) {
                const data = await fetchPoll(selectedId).catch(() => null);
                if (data?.conversation) setDetail(data.conversation);
              }
              await refreshList();
            }}
          />
        </aside>
      )}

      <NewMessageDialog
        open={newOpen}
        onOpenChange={setNewOpen}
        options={options}
        onOpened={async (id, label) => {
          setNewOpen(false);
          await openChat(id);
          if (label) toast.success(label);
          await refreshList();
        }}
      />
    </div>
  );
}

function ChatRow({
  c,
  selected,
  timeZone,
  now,
  showOrg,
  onOpen,
}: {
  c: ConversationSummary;
  selected: boolean;
  timeZone: string;
  now: Date;
  showOrg: boolean;
  onOpen: () => void;
}) {
  const unread = c.unread > 0;
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-current={selected ? 'true' : undefined}
      data-conversation={c.id}
      className={cn(
        'flex w-full min-w-0 items-center gap-2.5 rounded-sm px-2 py-2.5 text-left transition-colors focus-visible:focus-ring-inset',
        selected ? 'bg-accent-soft' : 'hover:bg-surface-2',
      )}
    >
      <ChatIcon kind={c.kind} title={c.title} />
      <span className="grid min-w-0 flex-1 gap-0.5">
        <span className="flex min-w-0 items-center gap-2">
          <b className={cn('min-w-0 flex-1 truncate text-small text-ink', unread ? 'font-bold' : 'font-semibold')}>
            {c.title}
          </b>
          {c.lastMessageAt && (
            <span className={cn('text-caption whitespace-nowrap tabular', unread ? 'font-semibold text-accent-ink' : 'text-ink-3')}>
              {msgWhen(c.lastMessageAt, timeZone, now)}
            </span>
          )}
        </span>
        <span className="flex min-w-0 items-center gap-2">
          <span className={cn('min-w-0 flex-1 truncate text-caption', unread ? 'text-ink-2' : 'text-ink-3')}>
            {c.kind !== 'direct' && (
              <span
                title={KIND_TIP[c.kind]}
                className="me-1.5 rounded-xs border border-line-strong px-1 text-[0.66rem] font-bold tracking-wide text-ink-3 uppercase"
              >
                {KIND_LABEL[c.kind]}
              </span>
            )}
            {showOrg && <span className="text-ink-3">{c.orgName} · </span>}
            {c.preview ??
              (c.kind === 'class'
                ? `${c.classStartsAt ? `${msgDayLabel(c.classStartsAt, timeZone, now)} · ` : ''}Questions about the class`
                : 'No messages yet')}
          </span>
          {c.muted && (
            <span className="text-[0.7rem] text-ink-3" title="Muted: new messages don’t add to your unread count">
              Muted
            </span>
          )}
          {unread && (
            <span
              className="inline-grid h-5 min-w-5 place-items-center rounded-full bg-accent px-1.5 text-[0.72rem] font-bold text-accent-contrast tabular"
              aria-label={`${c.unread} unread`}
            >
              {c.unread}
            </span>
          )}
        </span>
      </span>
    </button>
  );
}

function mergeMessages(prev: MessageView[], next: MessageView[]): MessageView[] {
  const byId = new Map(prev.map((m) => [m.id, m]));
  for (const m of next) byId.set(m.id, m);
  return [...byId.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
}

function isOkEnvelope(body: unknown): body is { ok: true; data: unknown } {
  return typeof body === 'object' && body !== null && 'ok' in body && body.ok === true && 'data' in body;
}

function errorMessageOf(body: unknown): string | null {
  if (typeof body !== 'object' || body === null || !('error' in body)) return null;
  const e = body.error;
  return typeof e === 'object' && e !== null && 'message' in e && typeof e.message === 'string' ? e.message : null;
}
