'use client';

import { Info, MessageSquare, Users, Video } from 'lucide-react';
import { Avatar, IconButton, cn } from '@/components/ui';
import type { ConversationKind } from '@/db/schema';

export type MessengerAs = 'teacher' | 'student';

/** Avatar for direct chats; a tinted kind icon for batch, class and group chats. */
export function ChatIcon({ kind, title, size = 'md' }: { kind: ConversationKind; title: string; size?: 'sm' | 'md' | 'lg' }) {
  if (kind === 'direct') return <Avatar name={title} size={size} decorative />;
  const Icon = kind === 'batch' ? Users : kind === 'class' ? Video : MessageSquare;
  const tone =
    kind === 'batch' ? 'bg-accent-soft text-accent-ink' : kind === 'class' ? 'bg-info-soft text-info' : 'bg-surface-2 text-ink-2';
  const dim = size === 'lg' ? 'size-12' : size === 'sm' ? 'size-7' : 'size-10';
  return (
    <span aria-hidden className={cn('grid shrink-0 place-items-center rounded-full', tone, dim)}>
      <Icon className="size-[55%]" />
    </span>
  );
}

export function InfoButton({ open, onClick }: { open: boolean; onClick: () => void }) {
  return (
    <IconButton
      label="Chat details"
      icon={<Info />}
      onClick={onClick}
      aria-pressed={open}
      className={cn(open && 'bg-accent-soft text-accent-ink')}
    />
  );
}
