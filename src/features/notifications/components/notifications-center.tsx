'use client';

import { useMemo, useState } from 'react';
import { Check, Settings } from 'lucide-react';
import { Button, Card, PageHeader, Tabs, TabsList, TabsTrigger } from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useAction } from '@/lib/actions/use-action';
import { dismissNotificationAction, markNotificationsReadAction, restoreDismissedAction } from '../actions';
import { CATEGORY_LABELS, type NotificationCategory } from '../catalog';
import { matchesFilterClient } from '../filter';
import type { InboxItem } from '../server/inbox';
import { NotificationItem } from './notification-item';

export interface NotificationsCenterProps {
  audience: 'teacher' | 'student';
  timeZone: string;
  items: InboxItem[];
  dismissed: number;
  /** Start of "today" in the viewer's time zone (ISO), for the Today / Earlier groups. */
  todayStart: string;
}

/** The notifications page: filter tabs with counts, Today / Earlier groups, dismiss and restore. */
export function NotificationsCenter({
  audience,
  items: initial,
  dismissed: initialDismissed,
  todayStart,
}: NotificationsCenterProps) {
  const [items, setItems] = useState(initial);
  const [dismissed, setDismissed] = useState(initialDismissed);
  const [filter, setFilter] = useState<string>('all');
  const mark = useAction(markNotificationsReadAction);
  const dismiss = useAction(dismissNotificationAction);
  const restore = useAction(restoreDismissedAction);
  const now = new Date();

  const tabs = useMemo(() => {
    const cats = CATEGORY_LABELS[audience];
    return [
      { value: 'all', label: 'All' },
      { value: 'unread', label: 'Unread' },
      ...(Object.entries(cats) as [NotificationCategory, string][]).map(([value, label]) => ({
        value,
        label,
      })),
    ];
  }, [audience]);
  const count = (f: string) => items.filter((i) => matchesFilterClient(i, f)).length;
  const list = items.filter((i) => matchesFilterClient(i, filter));
  const groups = [
    { label: 'Today', items: list.filter((i) => i.createdAt >= todayStart) },
    { label: 'Earlier', items: list.filter((i) => i.createdAt < todayStart) },
  ].filter((g) => g.items.length);
  const unread = items.filter((i) => !i.read).length;

  const onRead = async (id: string) => {
    setItems((prev) => prev.map((i) => (i.id === id ? { ...i, read: true } : i)));
    await mark.execute({ ids: [id] });
  };
  const onDismiss = async (id: string) => {
    const r = await dismiss.execute({ id });
    if (r.ok) {
      setItems((prev) => prev.filter((i) => i.id !== id));
      setDismissed((d) => d + 1);
      toast.success('Notification dismissed');
    }
  };

  return (
    <>
      <PageHeader
        title="Notifications"
        description={
          audience === 'teacher'
            ? 'What changed in your classes, and the next step for each.'
            : 'What your teachers shared and what’s due, with the next step for each.'
        }
        actions={
          <>
            {unread > 0 && (
              <Button
                iconLeft={<Check aria-hidden />}
                loading={mark.isPending}
                onClick={async () => {
                  const r = await mark.execute({ ids: 'all' });
                  if (r.ok) {
                    setItems((prev) => prev.map((i) => ({ ...i, read: true })));
                    toast.success('All notifications marked as read');
                  }
                }}
              >
                Mark all as read
              </Button>
            )}
            <Button asChild variant="ghost" iconLeft={<Settings aria-hidden />}>
              <a href="#preferences">Notification settings</a>
            </Button>
          </>
        }
      />
      <Tabs value={filter} onValueChange={setFilter}>
        <TabsList aria-label="Filter notifications">
          {tabs.map((t) => (
            // The tabs filter one list (no separate panels): point them at it so aria-controls is valid.
            <TabsTrigger
              key={t.value}
              value={t.value}
              count={count(t.value)}
              aria-controls="notification-list"
            >
              {t.label}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      <div id="notification-list" className="contents">
        {groups.length ? (
          groups.map((g) => (
            <section key={g.label} className="grid gap-2" aria-label={g.label}>
              <span className="eyebrow">{g.label}</span>
              <Card padding="none" className="px-4.5 py-1">
                {g.items.map((n) => (
                  <NotificationItem
                    key={n.id}
                    item={n}
                    now={now}
                    page
                    onRead={onRead}
                    onDismiss={onDismiss}
                  />
                ))}
              </Card>
            </section>
          ))
        ) : (
          <Card className="grid justify-items-center gap-2 py-10 text-center text-ink-3">
            <Check aria-hidden className="size-6" />
            <p className="text-small">
              {filter === 'unread'
                ? 'You’re all caught up.'
                : items.length === 0
                  ? 'No notifications yet. They show up here when something changes in your classes.'
                  : 'No notifications here.'}
            </p>
          </Card>
        )}
      </div>
      {dismissed > 0 && (
        <p className="text-small text-ink-3">
          {dismissed} dismissed ·{' '}
          <Button
            size="sm"
            variant="ghost"
            loading={restore.isPending}
            onClick={async () => {
              const r = await restore.execute({});
              if (r.ok) {
                setDismissed(0);
                window.location.reload();
              }
            }}
          >
            Show them again
          </Button>
        </p>
      )}
    </>
  );
}
