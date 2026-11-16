'use client';

import { Check, MessageCircle, Play, Send, Video } from 'lucide-react';
import NextLink from 'next/link';
import { useState, type ReactNode } from 'react';
import { Avatar, Badge, Button, Input } from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { formatRelative } from '@/lib/dates';
// eslint-disable-next-line no-restricted-imports -- recording's public UI entry (see src/features/recording/ui.ts)
import { fmtClock } from '@/features/recording/ui';
import { answerQuestionAction, resolveQuestionAction } from '../actions';
import type { ChatCommentsCard, ChatQuestionCard, ClassChatCard } from '../server/comments';
import { CommentThread } from './transcript-comments';

export type { ClassChatCard };

function MomentChip({ href, atSec }: { href: string; atSec: number }) {
  return (
    <Button asChild size="sm" variant="secondary" iconLeft={<Play aria-hidden />} className="font-mono">
      <NextLink href={href} aria-label={`Open the recording at ${fmtClock(atSec)}`}>
        {fmtClock(atSec)}
      </NextLink>
    </Button>
  );
}

function CardShell({ tag, icon, aside, children }: { tag: string; icon: ReactNode; aside?: ReactNode; children: ReactNode }) {
  return (
    <article
      data-testid="class-chat-card"
      className="mx-auto my-2 grid w-full max-w-[680px] gap-2 self-stretch rounded-sm border border-s-[3px] border-line border-s-accent bg-surface px-3.5 py-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-caption font-bold tracking-wide text-accent-ink uppercase [&_svg]:size-3.5">
          {icon}
          {tag}
        </span>
        {aside}
      </div>
      {children}
    </article>
  );
}

function QuestionCard({ card, as, onChanged }: { card: ChatQuestionCard; as: 'teacher' | 'student'; onChanged: () => void }) {
  const [replying, setReplying] = useState(false);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const status =
    card.status === 'resolved' ? (
      <Badge tone="success" icon={<Check aria-hidden className="size-3.5" />}>
        Resolved
      </Badge>
    ) : card.status === 'answered' ? (
      <Badge tone="success">Answered</Badge>
    ) : (
      <Badge tone="warning">Waiting for a reply</Badge>
    );
  const send = async () => {
    if (!text.trim()) return;
    setBusy(true);
    const res = await answerQuestionAction({ questionId: card.id, body: text, makePublic: card.isPublic });
    setBusy(false);
    if (!res.ok) return void toast.error(res.error.message);
    toast.success(`Reply sent to ${card.author.split(' ')[0]}`);
    setText('');
    setReplying(false);
    onChanged();
  };
  return (
    <CardShell tag="Question in class Q&A" icon={<MessageCircle aria-hidden />} aside={status}>
      <div className="flex flex-wrap items-center gap-2 text-small">
        <Avatar name={card.author} size="xs" decorative />
        <b className="text-ink">{card.mine ? 'You' : card.author}</b>
        <span className="text-caption text-ink-3">{formatRelative(card.createdAt)}</span>
        {as === 'teacher' && !card.isPublic && (
          <Badge size="sm" tone="neutral">
            Only you see it
          </Badge>
        )}
        {card.atSec !== null && <MomentChip href={card.href} atSec={card.atSec} />}
      </div>
      <p className="text-body text-ink">{card.text}</p>
      {card.replies.length > 0 && (
        <ul className="grid gap-2 border-s-2 border-line ps-3">
          {card.replies.map((r) => (
            <li key={r.id} className="grid gap-0.5">
              <span className="flex flex-wrap items-center gap-1.5 text-caption">
                <b className="text-ink">{r.author}</b>
                {r.byTeacher && (
                  <Badge size="sm" tone="accent">
                    Teacher
                  </Badge>
                )}
                <span className="text-ink-3">{formatRelative(r.createdAt)}</span>
              </span>
              <p className="text-small whitespace-pre-wrap text-ink-2">{r.body}</p>
            </li>
          ))}
        </ul>
      )}
      {as === 'teacher' ? (
        replying ? (
          <div className="flex items-start gap-2">
            <Input
              className="min-w-0 flex-1"
              autoFocus
              value={text}
              maxLength={4000}
              placeholder="Reply to this question"
              aria-label="Reply to this question"
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void send();
                }
              }}
            />
            <Button size="sm" variant="primary" iconLeft={<Send aria-hidden />} loading={busy} onClick={() => void send()}>
              Reply
            </Button>
          </div>
        ) : (
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="ghost" iconLeft={<MessageCircle aria-hidden />} onClick={() => setReplying(true)}>
              Reply
            </Button>
            {card.status !== 'resolved' && (
              <Button
                size="sm"
                variant="ghost"
                iconLeft={<Check aria-hidden />}
                onClick={async () => {
                  const res = await resolveQuestionAction({ questionId: card.id });
                  if (!res.ok) return void toast.error(res.error.message);
                  toast.success('Question resolved');
                  onChanged();
                }}
              >
                Mark resolved
              </Button>
            )}
          </div>
        )
      ) : (
        <div>
          <Button asChild size="sm" variant="ghost" iconLeft={<Video aria-hidden />}>
            <NextLink href={card.href}>Open in the class</NextLink>
          </Button>
        </div>
      )}
    </CardShell>
  );
}

function CommentsCard({ card, as, classId, onChanged }: { card: ChatCommentsCard; as: 'teacher' | 'student'; classId: string; onChanged: () => void }) {
  const [comments, setComments] = useState(card.comments);
  const [seen, setSeen] = useState(card.comments);
  if (seen !== card.comments) {
    setSeen(card.comments);
    setComments(card.comments);
  }
  return (
    <CardShell tag="Comments on the recording" icon={<Video aria-hidden />} aside={<MomentChip href={card.href} atSec={card.atSec} />}>
      <blockquote className="rounded-sm border-s-2 border-line-strong bg-surface-2 px-3 py-1.5 text-small text-ink-2">
        <b className="text-ink">{card.line.speaker}:</b> {card.line.text.length > 160 ? `${card.line.text.slice(0, 159)}…` : card.line.text}
      </blockquote>
      <CommentThread
        classId={classId}
        segmentId={card.id}
        as={as}
        comments={comments}
        placeholder="Reply to this comment"
        onChanged={(next) => {
          setComments(next);
          onChanged();
        }}
      />
    </CardShell>
  );
}

/** A class_qa card inside a class chat (messaging): a question with its replies, or a transcript comment thread. */
export function ClassChatCardView({
  card,
  as,
  classId,
  onChanged,
}: {
  card: ClassChatCard;
  as: 'teacher' | 'student';
  classId: string;
  onChanged: () => void;
}) {
  return card.kind === 'question' ? (
    <QuestionCard card={card} as={as} onChanged={onChanged} />
  ) : (
    <CommentsCard card={card} as={as} classId={classId} onChanged={onChanged} />
  );
}
