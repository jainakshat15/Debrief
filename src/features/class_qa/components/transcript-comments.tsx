'use client';

import { MessageCircle, Send, Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useCallback, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Avatar, Badge, Button, IconButton, Input, cn } from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { formatRelative } from '@/lib/dates';
import { addCommentAction, deleteCommentAction } from '../actions';
import type { CommentThreads, CommentView } from '../server/comments';

export type { CommentThreads, CommentView };

/** One comment thread: the comments, then a reply box ("Comment on this moment" / "Reply"). */
export function CommentThread({
  classId,
  segmentId,
  as,
  comments,
  onChanged,
  autoFocus = false,
  placeholder,
}: {
  classId: string;
  segmentId: string;
  as: 'teacher' | 'student';
  comments: readonly CommentView[];
  onChanged: (next: CommentView[]) => void;
  autoFocus?: boolean;
  placeholder?: string;
}) {
  const router = useRouter();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const label = placeholder ?? (comments.length ? 'Reply' : 'Comment on this moment');

  const send = async () => {
    if (!text.trim()) return setError('Write a comment first.');
    setBusy(true);
    const res = await addCommentAction({ as, classId, segmentId, body: text });
    setBusy(false);
    if (!res.ok) {
      setError(res.error.fieldErrors?.body?.[0] ?? res.error.message);
      return;
    }
    const first = comments[0];
    onChanged([
      ...comments,
      {
        id: res.data.id,
        segmentId,
        atSec: first?.atSec ?? 0,
        body: text.trim(),
        author: 'You',
        byTeacher: as === 'teacher',
        mine: true,
        canDelete: true,
        createdAt: new Date().toISOString(),
      },
    ]);
    setText('');
    setError(null);
    toast.success(comments.length ? 'Reply posted' : 'Comment posted');
    router.refresh();
  };

  const remove = async (id: string) => {
    const res = await deleteCommentAction({ as, commentId: id });
    if (!res.ok) return void toast.error(res.error.message);
    onChanged(comments.filter((c) => c.id !== id));
    toast.success('Comment deleted');
    router.refresh();
  };

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void send();
    }
  };

  return (
    <div className="grid gap-2" data-testid="comment-thread">
      {comments.length > 0 && (
        <ul className="grid gap-2 border-s-2 border-line ps-3">
          {comments.map((c) => (
            <li key={c.id} className="grid gap-0.5">
              <span className="flex flex-wrap items-center gap-1.5 text-caption">
                <Avatar name={c.author} size="xs" decorative />
                <b className="text-ink">{c.mine ? 'You' : c.author}</b>
                {c.byTeacher && (
                  <Badge size="sm" tone="accent">
                    Teacher
                  </Badge>
                )}
                <span className="text-ink-3">{formatRelative(c.createdAt)}</span>
                {c.canDelete && (
                  <IconButton
                    size="sm"
                    variant="ghost"
                    label="Delete comment"
                    icon={<Trash2 />}
                    className="ms-auto"
                    onClick={() => void remove(c.id)}
                  />
                )}
              </span>
              <p className="text-small whitespace-pre-wrap text-ink-2">{c.body}</p>
            </li>
          ))}
        </ul>
      )}
      <div className="flex items-start gap-2">
        <Input
          className="min-w-0 flex-1"
          value={text}
          autoFocus={autoFocus}
          maxLength={2000}
          placeholder={label}
          aria-label={label}
          aria-invalid={!!error}
          onChange={(e) => {
            setText(e.target.value);
            setError(null);
          }}
          onKeyDown={onKey}
        />
        <IconButton label="Send comment" icon={<Send />} variant="primary" loading={busy} onClick={() => void send()} />
      </div>
      {error && (
        <p role="alert" className="text-caption text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

/**
 * Per-line comments for the transcript pane: a "Comment" / "2 replies" button on every line and the thread under the
 * line when open. Returns render functions for `TranscriptPanel`'s `lineAction` / `lineBelow`.
 */
export function useTranscriptComments({
  classId,
  as,
  threads,
}: {
  classId: string;
  as: 'teacher' | 'student';
  threads: CommentThreads;
}) {
  const [local, setLocal] = useState<CommentThreads>(threads);
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set());
  const [focus, setFocus] = useState<string | null>(null);
  // New data from the server (router.refresh) replaces the local copy.
  const [seen, setSeen] = useState(threads);
  if (seen !== threads) {
    setSeen(threads);
    setLocal(threads);
  }

  const toggle = useCallback((id: string) => {
    setOpen((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    setFocus(id);
  }, []);
  const openThread = useCallback((id: string) => {
    setOpen((cur) => new Set(cur).add(id));
    setFocus(id);
  }, []);

  const lineAction = (line: { id: string; speaker: string }): ReactNode => {
    const n = local[line.id]?.length ?? 0;
    return (
      <Button
        size="sm"
        variant="ghost"
        iconLeft={<MessageCircle />}
        aria-expanded={open.has(line.id)}
        aria-label={n ? `${n} comment${n === 1 ? '' : 's'} on this line` : `Comment on ${line.speaker}'s line`}
        className={cn('text-ink-3', n ? 'text-accent-ink' : 'opacity-70 group-hover:opacity-100 max-sm:opacity-100')}
        onClick={() => toggle(line.id)}
      >
        {n ? `${n} ${n === 1 ? 'reply' : 'replies'}` : <span className="max-sm:sr-only">Comment</span>}
      </Button>
    );
  };

  const lineBelow = (line: { id: string }): ReactNode =>
    open.has(line.id) ? (
      <div className="ms-10 mb-2 me-2 rounded-md bg-surface-2 p-2.5">
        <CommentThread
          classId={classId}
          segmentId={line.id}
          as={as}
          comments={local[line.id] ?? []}
          autoFocus={focus === line.id}
          onChanged={(next) => setLocal((cur) => ({ ...cur, [line.id]: next }))}
        />
      </div>
    ) : null;

  const count = Object.values(local).reduce((n, t) => n + t.length, 0);
  return { lineAction, lineBelow, openThread, threads: local, count };
}
