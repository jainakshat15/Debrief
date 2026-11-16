'use client';

import { Fragment, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import NextLink from 'next/link';
import { ArrowLeft, Download, Megaphone, MessageSquare, MoreHorizontal, Paperclip, Play, Send, Trash2, Users, Video, X } from 'lucide-react';
import {
  Avatar,
  Button,
  ConfirmDialog,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  ErrorState,
  IconButton,
  SkeletonList,
  Spinner,
  cn,
  formatBytes,
} from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useAction } from '@/lib/actions/use-action';
// Optional integration: class_qa cards in class chats (the server only sends cards when class_qa is on).
// eslint-disable-next-line no-restricted-imports -- class_qa's public UI entry (src/features/class_qa/ui.ts)
import { ClassChatCardView, type ClassChatCard } from '@/features/class_qa/ui';
import { deleteMessageAction, sendMessageAction } from '../actions';
import { clock, continuesPrevious, msgDayLabel, msgTime, sameDay } from '../format';
import type { ConversationDetail, MessageView } from '../server/conversations';
import { MAX_ATTACHMENTS, MESSAGE_MAX_LENGTH } from '../server/rules';
import { ChatIcon, InfoButton, type MessengerAs } from './chat-icon';
import { uploadAttachment } from './upload';

const MAX_FILE_BYTES = 20 * 1024 * 1024;

interface PendingFile {
  key: string;
  name: string;
  size: number;
  fileId: string | null;
  error: string | null;
}

export interface ConversationPaneProps {
  as: MessengerAs;
  timeZone: string;
  now: Date;
  detail: ConversationDetail | null;
  messages: MessageView[];
  loading: boolean;
  error: string | null;
  infoOpen: boolean;
  onToggleInfo: () => void;
  onBack: () => void;
  onRetry: () => void;
  onSent: (m: MessageView) => void;
  onDeleted: (id: string) => void;
  /** Reloads the open chat (after acting on a class_qa card). */
  onRefresh: () => void;
}

type TimelineItem =
  | { type: 'msg'; at: string; m: MessageView }
  | { type: 'card'; at: string; card: ClassChatCard };

export function ConversationPane(props: ConversationPaneProps) {
  const { detail, messages, loading, error } = props;
  const threadRef = useRef<HTMLDivElement>(null);
  const lastId = messages.at(-1)?.id;

  useLayoutEffect(() => {
    const el = threadRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [lastId, detail?.id]);

  if (error) {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <PaneHeaderBack onBack={props.onBack} />
        <div className="m-auto p-6">
          <ErrorState title="Couldn't open this chat" description={error} onRetry={props.onRetry} />
        </div>
      </div>
    );
  }
  if (loading || !detail) {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <PaneHeaderBack onBack={props.onBack} />
        <div className="p-4">
          <SkeletonList rows={5} />
        </div>
      </div>
    );
  }

  const timeline: TimelineItem[] = [
    ...messages.map((m) => ({ type: 'msg' as const, at: m.createdAt, m })),
    ...(detail.cards ?? []).map((card) => ({ type: 'card' as const, at: card.lastAt, card })),
  ].sort((a, b) => a.at.localeCompare(b.at));
  const lastMine = [...messages].reverse().find((m) => m.mine && !m.deleted);
  const seen = lastMine ? seenLabel(detail, lastMine) : null;

  return (
    <>
      <header className="flex min-w-0 items-center gap-2.5 border-b border-line px-4 py-3 max-sm:px-3">
        <IconButton label="Back to chats" icon={<ArrowLeft />} onClick={props.onBack} className="-ms-2 md:hidden" />
        <ChatIcon kind={detail.kind} title={detail.title} />
        <div className="min-w-0 flex-1">
          <b className="block truncate font-display text-h4 text-ink" data-testid="conversation-title">
            {detail.title}
          </b>
          <p className="truncate text-small text-ink-3">{detail.subtitle}</p>
        </div>
        {detail.class && (
          <Button asChild size="sm" iconLeft={<Video aria-hidden />} className="max-sm:hidden">
            <NextLink href={detail.class.href}>Open class</NextLink>
          </Button>
        )}
        <InfoButton open={props.infoOpen} onClick={props.onToggleInfo} />
      </header>

      <div
        ref={threadRef}
        data-testid="message-thread"
        aria-live="polite"
        aria-relevant="additions"
        className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto bg-bg px-4 py-3.5 max-sm:px-3"
      >
        <Intro detail={detail} as={props.as} />
        {timeline.length === 0 ? (
          <div className="m-auto grid justify-items-center gap-2 text-center text-ink-3">
            <MessageSquare aria-hidden className="size-6" />
            <p className="text-small">No messages yet. Say hello.</p>
          </div>
        ) : (
          timeline.map((it, i) => {
            const prevItem = timeline[i - 1];
            const newDay = !prevItem || !sameDay(prevItem.at, it.at, props.timeZone);
            const prev = prevItem?.type === 'msg' ? prevItem.m : undefined;
            return (
              <Fragment key={it.type === 'msg' ? it.m.id : `card:${it.card.kind}:${it.card.id}`}>
                {newDay && (
                  <div className="sticky -top-3.5 z-1 my-2.5 flex justify-center">
                    <span className="rounded-full border border-line bg-surface px-2.5 py-0.5 text-caption font-semibold text-ink-2">
                      {msgDayLabel(it.at, props.timeZone, props.now)}
                    </span>
                  </div>
                )}
                {it.type === 'msg' ? (
                  <Bubble
                    m={it.m}
                    as={props.as}
                    kind={detail.kind}
                    cont={!newDay && !!prev && continuesPrevious(prev, it.m)}
                    timeZone={props.timeZone}
                    onDeleted={props.onDeleted}
                  />
                ) : (
                  detail.class && (
                    <ClassChatCardView card={it.card} as={props.as} classId={detail.class.id} onChanged={props.onRefresh} />
                  )
                )}
              </Fragment>
            );
          })
        )}
        {seen && <p className="self-end pe-1 text-caption text-ink-3">{seen}</p>}
      </div>

      {detail.canPost ? (
        <Composer detail={detail} as={props.as} onSent={props.onSent} />
      ) : (
        <p className="flex items-center gap-2 border-t border-line bg-surface px-4 py-3 text-small text-ink-2">
          <Megaphone aria-hidden className="size-4 text-ink-3" />
          Only teachers post in this batch chat. You can still message your teacher directly.
        </p>
      )}
    </>
  );
}

function PaneHeaderBack({ onBack }: { onBack: () => void }) {
  return (
    <div className="flex items-center border-b border-line px-2 py-1.5 md:hidden">
      <Button variant="ghost" size="sm" iconLeft={<ArrowLeft aria-hidden />} onClick={onBack}>
        Back to chats
      </Button>
    </div>
  );
}

function Intro({ detail, as }: { detail: ConversationDetail; as: MessengerAs }) {
  let text: string | null = null;
  let Icon = MessageSquare;
  if (detail.kind === 'batch') {
    Icon = detail.announcementOnly ? Megaphone : Users;
    text = detail.announcementOnly
      ? `Announcements for ${detail.batch?.name ?? 'this batch'}. Only teachers post here; everyone in the batch can read, including students who join later.`
      : `Everyone in ${detail.batch?.name ?? 'the batch'} is in this chat, including students who join later.`;
  } else if (detail.kind === 'class') {
    Icon = Video;
    text = as === 'teacher' ? 'Students in this class can post here.' : 'Everyone in this class can read and reply.';
  } else if (detail.kind === 'group') {
    Icon = Users;
    text = 'Only the people in this group can read it.';
  }
  if (!text) return null;
  return (
    <p className="mb-2 flex max-w-[520px] items-start gap-2 self-center rounded-sm border border-dashed border-line-strong bg-surface px-3 py-2 text-caption text-ink-2">
      <Icon aria-hidden className="mt-0.5 size-[15px] shrink-0 text-accent-ink" />
      {text}
    </p>
  );
}

function Bubble({
  m,
  as,
  kind,
  cont,
  timeZone,
  onDeleted,
}: {
  m: MessageView;
  as: MessengerAs;
  kind: ConversationDetail['kind'];
  cont: boolean;
  timeZone: string;
  onDeleted: (id: string) => void;
}) {
  const teacher = m.authorRole === 'teacher' && !m.mine;
  const showName = !m.mine && !cont && kind !== 'direct';
  const [confirm, setConfirm] = useState(false);
  const del = useAction(deleteMessageAction, {
    onSuccess: () => {
      onDeleted(m.id);
      toast.success('Message deleted');
    },
  });
  return (
    <div
      data-testid="message"
      data-mine={m.mine ? 'true' : 'false'}
      // Tapping a bubble (phones) or tabbing to it reveals its actions; they are never hover-only.
      tabIndex={m.canDelete ? 0 : undefined}
      className={cn(
        'group flex max-w-[min(78%,620px)] items-end gap-2 rounded-md outline-none focus-visible:focus-ring max-md:max-w-[88%]',
        cont ? 'mt-0' : 'mt-1.5',
        m.mine && 'flex-row-reverse self-end',
      )}
    >
      {!m.mine && (cont ? <span className="w-6 shrink-0" /> : <Avatar name={m.authorName} size="xs" decorative />)}
      <div
        className={cn(
          'grid min-w-0 gap-0.5 border px-2.75 pt-1.75 pb-1.25',
          m.mine
            ? 'rounded-[14px_14px_4px_14px] border-accent bg-accent text-accent-contrast'
            : teacher
              ? 'rounded-[14px_14px_14px_4px] border-transparent bg-info-soft text-ink'
              : 'rounded-[14px_14px_14px_4px] border-line bg-surface text-ink',
          m.deleted && 'border-dashed border-line bg-surface text-ink-3',
        )}
      >
        {showName && (
          <span className={cn('inline-flex items-center gap-1.5 text-caption font-bold', teacher ? 'text-info' : 'text-ink-2')}>
            {m.authorName}
            {m.authorRole === 'teacher' && (
              <span className="rounded-full bg-surface px-1.5 text-[0.62rem] font-bold text-info">Teacher</span>
            )}
          </span>
        )}
        {m.moment && (
          <NextLink
            href={m.moment.href}
            title={`Open the class recording at ${clock(m.moment.atSeconds)}`}
            className={cn(
              'inline-flex max-w-full items-center gap-1.5 justify-self-start truncate rounded-full border px-2.5 py-0.5 font-mono text-caption font-semibold no-underline',
              m.mine ? 'border-transparent bg-accent-contrast text-accent' : 'border-line-strong bg-surface text-accent-ink',
            )}
          >
            <Play aria-hidden className="size-3 fill-current" /> {clock(m.moment.atSeconds)} · {m.moment.classTitle}
          </NextLink>
        )}
        {m.ref && (
          <NextLink
            href={m.ref.href}
            className={cn('justify-self-start text-caption font-semibold underline', m.mine ? 'text-accent-contrast' : 'text-accent-ink')}
          >
            {m.ref.label}
          </NextLink>
        )}
        {m.deleted ? (
          <p className="text-small italic">Message deleted</p>
        ) : (
          m.body && <p className="text-body whitespace-pre-wrap [overflow-wrap:anywhere]">{m.body}</p>
        )}
        {m.attachments.map((a) => (
          <a
            key={a.fileId}
            href={`/api/files/${a.fileId}`}
            className={cn(
              'flex items-center gap-2 rounded-sm border px-2 py-1.5 text-small no-underline',
              m.mine ? 'border-accent-contrast/40 text-accent-contrast' : 'border-line bg-surface-2 text-ink',
            )}
          >
            <Download aria-hidden className="size-4 shrink-0" />
            <span className="min-w-0 flex-1 truncate">{a.filename}</span>
            <span className="text-caption opacity-80">{formatBytes(a.sizeBytes)}</span>
          </a>
        ))}
        <span className={cn('justify-self-end text-[0.68rem] tabular', m.mine ? 'opacity-75' : 'text-ink-3')}>
          {msgTime(m.createdAt, timeZone)}
        </span>
      </div>
      {m.canDelete && (
        <>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <IconButton
                label="Message actions"
                icon={<MoreHorizontal />}
                size="sm"
                className="opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 focus-visible:opacity-100"
              />
            </DropdownMenuTrigger>
            <DropdownMenuContent align={m.mine ? 'end' : 'start'}>
              <DropdownMenuItem tone="danger" icon={<Trash2 />} onSelect={() => setConfirm(true)}>
                Delete message
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <ConfirmDialog
            open={confirm}
            onOpenChange={setConfirm}
            tone="danger"
            title="Delete this message?"
            description={
              m.mine ? 'It disappears for everyone in the chat.' : `It disappears for everyone in the chat. ${m.authorName} isn’t told.`
            }
            confirmLabel="Delete message"
            onConfirm={async () => {
              const r = await del.execute({ as, messageId: m.id });
              if (!r.ok) throw new Error(r.error.message);
            }}
          />
        </>
      )}
    </div>
  );
}

function seenLabel(detail: ConversationDetail, last: MessageView): string | null {
  const at = new Date(last.createdAt).getTime();
  const seen = detail.seenBy.filter((s) => s.lastReadAt && new Date(s.lastReadAt).getTime() >= at);
  if (detail.kind === 'direct') return seen.length ? 'Seen' : 'Sent';
  if (seen.length === 0) return 'Sent';
  return `Seen by ${seen.length} of ${detail.seenBy.length}`;
}

function Composer({ detail, as, onSent }: { detail: ConversationDetail; as: MessengerAs; onSent: (m: MessageView) => void }) {
  const draftKey = `debrief-draft:${detail.id}`;
  const [text, setText] = useState('');
  const [files, setFiles] = useState<PendingFile[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);
  const boxRef = useRef<HTMLTextAreaElement>(null);
  const send = useAction(sendMessageAction);

  // Restore the draft after hydration (sessionStorage isn't available on the server).
  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reading browser-only storage once per chat
      setText(window.sessionStorage.getItem(draftKey) ?? '');
    } catch {
      setText('');
    }
    setFiles([]);
    if (window.innerWidth > 900) boxRef.current?.focus();
  }, [draftKey]);

  const updateText = (v: string) => {
    setText(v);
    try {
      if (v) window.sessionStorage.setItem(draftKey, v);
      else window.sessionStorage.removeItem(draftKey);
    } catch {
      // Drafts are a convenience; ignore storage errors.
    }
  };

  const uploading = files.some((f) => !f.fileId && !f.error);
  const ready = files.filter((f) => f.fileId).map((f) => f.fileId as string);
  const canSend = !send.isPending && !uploading && (text.trim().length > 0 || ready.length > 0);

  const submit = async () => {
    if (!canSend) return;
    const r = await send.execute({ as, conversationId: detail.id, body: text, fileIds: ready.length ? ready : undefined });
    if (r.ok) {
      updateText('');
      setFiles([]);
      onSent(r.data);
      boxRef.current?.focus();
    }
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void submit();
    }
  };

  const addFiles = async (list: FileList | null) => {
    if (!list) return;
    const picked = [...list];
    if (files.length + picked.length > MAX_ATTACHMENTS) {
      toast.warning(`Attach up to ${MAX_ATTACHMENTS} files per message.`);
      return;
    }
    for (const file of picked) {
      const key = `${file.name}-${file.size}-${Math.random()}`;
      if (file.size > MAX_FILE_BYTES) {
        toast.error(`${file.name} is too big`, { description: 'Files can be up to 20 MB.' });
        continue;
      }
      setFiles((prev) => [...prev, { key, name: file.name, size: file.size, fileId: null, error: null }]);
      try {
        const id = await uploadAttachment(file, detail.orgId);
        setFiles((prev) => prev.map((f) => (f.key === key ? { ...f, fileId: id } : f)));
      } catch (error) {
        const message = error instanceof Error ? error.message : "Couldn't upload the file.";
        setFiles((prev) => prev.map((f) => (f.key === key ? { ...f, error: message } : f)));
        toast.error(message);
      }
    }
    if (fileInput.current) fileInput.current.value = '';
  };

  const to = detail.kind === 'direct' ? detail.title.split(' ')[0] : detail.title;
  const err = send.fieldErrors?.body?.[0] ?? send.fieldErrors?.fileIds?.[0];
  return (
    <div className="border-t border-line bg-surface px-3 py-2.5">
      {files.length > 0 && (
        <ul role="list" aria-label="Attachments" className="mb-2 flex flex-wrap gap-1.5">
          {files.map((f) => (
            <li
              key={f.key}
              className={cn(
                'flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-1 text-caption',
                f.error ? 'border-danger text-danger' : 'border-line bg-surface-2 text-ink-2',
              )}
            >
              {!f.fileId && !f.error ? <Spinner className="size-3" /> : <Paperclip aria-hidden className="size-3" />}
              <span className="max-w-[180px] truncate">{f.name}</span>
              <span className="text-ink-3">{formatBytes(f.size)}</span>
              <button
                type="button"
                aria-label={`Remove ${f.name}`}
                onClick={() => setFiles((prev) => prev.filter((x) => x.key !== f.key))}
                className="rounded-full p-0.5 hover:bg-surface focus-visible:focus-ring"
              >
                <X aria-hidden className="size-3" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex items-end gap-2">
        <input
          ref={fileInput}
          type="file"
          multiple
          hidden
          accept="image/*,.pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.txt,.csv,.zip"
          onChange={(e) => void addFiles(e.target.files)}
        />
        <IconButton label="Attach a file" icon={<Paperclip />} onClick={() => fileInput.current?.click()} />
        <textarea
          ref={boxRef}
          value={text}
          onChange={(e) => updateText(e.target.value)}
          onKeyDown={onKeyDown}
          rows={1}
          maxLength={MESSAGE_MAX_LENGTH}
          aria-label="Write a message"
          aria-invalid={err ? true : undefined}
          placeholder={`Message ${to}`}
          className="max-h-40 min-h-10 flex-1 resize-none rounded-sm border border-line-strong bg-surface px-3 py-2 text-body text-ink [field-sizing:content] placeholder:text-ink-3 focus-visible:focus-ring max-md:text-[16px]"
        />
        <Button variant="primary" onClick={() => void submit()} disabled={!canSend} loading={send.isPending} aria-label="Send" iconLeft={<Send aria-hidden />}>
          <span className="max-sm:hidden">Send</span>
        </Button>
      </div>
      {err && (
        <p role="alert" className="mt-1 text-caption text-danger">
          {err}
        </p>
      )}
      <p className="mt-1 text-caption text-ink-3 max-md:hidden">Enter sends · Shift + Enter for a new line</p>
    </div>
  );
}
