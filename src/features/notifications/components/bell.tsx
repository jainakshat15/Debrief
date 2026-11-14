'use client';

import { useCallback, useState } from 'react';
import NextLink from 'next/link';
import { Check, ChevronRight } from 'lucide-react';
import { NotificationBell } from '@/components/shell';
import { Button } from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useAction } from '@/lib/actions/use-action';
import { useVisiblePoll } from '@/features/messaging/components/use-visible-poll';
import { markNotificationsReadAction } from '../actions';
import type { InboxItem } from '../server/inbox';
import { NotificationItem } from './notification-item';

export interface BellSnapshot {
  unread: number;
  items: InboxItem[];
  total: number;
}

export interface NotificationBellContentProps {
  snapshot: BellSnapshot;
  /** Where "See all notifications" goes. */
  pageHref: string;
  onRead: (id: string) => Promise<void>;
  onReadAll: () => Promise<void>;
  onNavigate?: () => void;
}

/**
 * The popover body under the bell (header with "Mark all as read", the newest six — unread first — and
 * "See all notifications"). Exported for the shell's notifications slot.
 */
export function NotificationBellContent({ snapshot, pageHref, onRead, onReadAll, onNavigate }: NotificationBellContentProps) {
  const now = new Date();
  return (
    <div className="flex max-h-[inherit] flex-col">
      <div className="flex items-center justify-between gap-2 border-b border-line px-3.5 py-3">
        <h3 className="font-display text-h4 text-ink">Notifications</h3>
        {snapshot.unread > 0 ? (
          <Button size="sm" variant="ghost" onClick={() => void onReadAll()}>
            Mark all as read
          </Button>
        ) : (
          <span className="text-small text-ink-3">All caught up</span>
        )}
      </div>
      <div className="min-h-0 overflow-y-auto overscroll-contain px-3.5">
        {snapshot.items.length ? (
          snapshot.items.map((n) => (
            <NotificationItem key={n.id} item={n} now={now} onRead={onRead} onNavigate={onNavigate} />
          ))
        ) : (
          <div className="grid justify-items-center gap-2 py-8 text-center text-ink-3">
            <Check aria-hidden className="size-5" />
            <p className="text-small">Nothing new.</p>
          </div>
        )}
      </div>
      <NextLink
        href={pageHref}
        onClick={onNavigate}
        className="flex items-center justify-center gap-1.5 border-t border-line bg-surface-2 px-3.5 py-2.5 text-small font-semibold text-accent-ink no-underline hover:bg-accent-soft focus-visible:focus-ring-inset"
      >
        See all notifications{snapshot.total > snapshot.items.length ? ` (${snapshot.total})` : ''}
        <ChevronRight aria-hidden className="size-4" />
      </NextLink>
    </div>
  );
}

const POLL_MS = 30_000;

/** Bell + popover with live unread count (polls every 30 s while the tab is visible). */
export function NotificationBellLive({ initial, pageHref }: { initial: BellSnapshot; pageHref: string }) {
  const [snapshot, setSnapshot] = useState(initial);
  const [open, setOpen] = useState(false);
  const mark = useAction(markNotificationsReadAction, { onError: (e) => toast.error(e.message) });

  const refresh = useCallback(async () => {
    const res = await fetch('/api/notifications/bell', { cache: 'no-store' });
    if (!res.ok) throw new Error('bell');
    const body = (await res.json()) as { ok: boolean; data?: BellSnapshot };
    if (body.ok && body.data) setSnapshot(body.data);
  }, []);
  useVisiblePoll(refresh, POLL_MS);

  const onRead = async (id: string) => {
    setSnapshot((s) => ({
      ...s,
      unread: Math.max(0, s.unread - (s.items.some((i) => i.id === id && !i.read) ? 1 : 0)),
      items: s.items.map((i) => (i.id === id ? { ...i, read: true } : i)),
    }));
    await mark.execute({ ids: [id] });
  };
  const onReadAll = async () => {
    setSnapshot((s) => ({ ...s, unread: 0, items: s.items.map((i) => ({ ...i, read: true })) }));
    const r = await mark.execute({ ids: 'all' });
    if (r.ok) toast.success('All notifications marked as read');
  };

  return (
    <NotificationBell
      count={snapshot.unread}
      open={open}
      onOpenChange={(v) => {
        setOpen(v);
        if (v) void refresh().catch(() => undefined);
      }}
    >
      <NotificationBellContent
        snapshot={snapshot}
        pageHref={pageHref}
        onRead={onRead}
        onReadAll={onReadAll}
        onNavigate={() => setOpen(false)}
      />
    </NotificationBell>
  );
}
