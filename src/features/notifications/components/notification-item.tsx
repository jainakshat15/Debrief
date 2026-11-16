'use client';

import { useRouter } from 'next/navigation';
import {
  Award,
  Bell,
  BookOpen,
  CalendarDays,
  ClipboardList,
  Clock,
  FileCheck,
  FileText,
  ListChecks,
  MessageCircleQuestion,
  MessageSquare,
  Sparkles,
  Target,
  TrendingDown,
  Users,
  VideoOff,
  type LucideIcon,
} from 'lucide-react';
import { Button, cn } from '@/components/ui';
import { formatRelative } from '@/lib/dates';
import type { NotificationTone } from '../catalog';
import type { InboxItem } from '../server/inbox';

const ICONS: Record<string, LucideIcon> = {
  Award,
  Bell,
  BookOpen,
  CalendarDays,
  ClipboardList,
  Clock,
  FileCheck,
  FileText,
  ListChecks,
  MessageCircleQuestion,
  MessageSquare,
  Sparkles,
  Target,
  TrendingDown,
  Users,
  VideoOff,
};

const TONE: Record<NotificationTone, string> = {
  accent: 'bg-accent-soft text-accent-ink',
  blue: 'bg-info-soft text-info',
  violet: 'bg-surface-2 text-accent-ink',
  amber: 'bg-warning-soft text-warning',
  red: 'bg-danger-soft text-danger',
  neutral: 'bg-surface-2 text-ink-2',
};

export interface NotificationItemProps {
  item: InboxItem;
  now: Date;
  /** Page rows also offer Dismiss. */
  page?: boolean;
  onRead: (id: string) => Promise<void>;
  onDismiss?: (id: string) => Promise<void>;
  /** Called after the primary action navigates (e.g. close the popover). */
  onNavigate?: () => void;
}

/** One notification: what happened, context, the obvious next step, Mark as read (and Dismiss on the page). */
export function NotificationItem({ item, now, page, onRead, onDismiss, onNavigate }: NotificationItemProps) {
  const router = useRouter();
  const Icon = ICONS[item.icon] ?? Bell;
  return (
    <article
      data-testid="notification"
      data-read={item.read ? 'true' : 'false'}
      className="relative flex gap-3 border-b border-line py-3 last:border-b-0"
    >
      <span aria-hidden className={cn('grid size-8 shrink-0 place-items-center rounded-sm', TONE[item.tone])}>
        <Icon className="size-4" />
      </span>
      <div className="grid min-w-0 flex-1 gap-1">
        <div className="flex items-start justify-between gap-2 pe-3.5">
          <b className="text-small text-ink">{item.title}</b>
          <time dateTime={item.createdAt} className="text-caption whitespace-nowrap text-ink-3">
            {formatRelative(item.createdAt, now)}
          </time>
        </div>
        {item.body && <p className="text-small text-ink-2 [overflow-wrap:anywhere]">{item.body}</p>}
        <div className="flex flex-wrap gap-1.5 pt-0.5">
          {item.href && (
            <Button
              size="sm"
              variant="primary"
              onClick={async () => {
                if (!item.read) await onRead(item.id);
                onNavigate?.();
                router.push(item.href as string);
              }}
            >
              {item.actionLabel}
            </Button>
          )}
          {item.secondary && (
            <Button
              size="sm"
              variant="secondary"
              onClick={async () => {
                if (!item.read) await onRead(item.id);
                onNavigate?.();
                router.push(item.secondary?.href as string);
              }}
            >
              {item.secondary.label}
            </Button>
          )}
          {!item.read && (
            <Button size="sm" variant="ghost" onClick={() => void onRead(item.id)}>
              Mark as read
            </Button>
          )}
          {page && onDismiss && (
            <Button
              size="sm"
              variant="ghost"
              title="Hide this notification. You can bring it back at the bottom of this page."
              onClick={() => void onDismiss(item.id)}
            >
              Dismiss
            </Button>
          )}
        </div>
      </div>
      {!item.read && (
        <span className="absolute top-[17px] right-0 size-2 rounded-full bg-accent">
          <span className="sr-only">Unread</span>
        </span>
      )}
    </article>
  );
}
