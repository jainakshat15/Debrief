'use client';

import { Check, CheckCircle2, Clock, ExternalLink, MessageSquareQuote } from 'lucide-react';
import NextLink from 'next/link';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Badge, Button, Card, cn } from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { formatDateTime } from '@/lib/dates';
import { setProgressAction } from '../actions';
import type { ContentType } from '@/db/schema/content';
import { ContentTypeBadge } from './content-type-badge';

export interface SplitItem {
  id: string;
  type: ContentType;
  title: string;
  dueAt: string | null;
  done: boolean;
  message: string | null;
  teacherName: string;
  href: string;
  /** Rendered difficulty badge (server). */
  level: ReactNode;
}

/**
 * Student class "Content" tab as the prototype's split pane: the class's shared items on the left (type, due date,
 * done state), the selected item on the right. Opening an item counts as opened; "Mark as complete" finishes it.
 * Each item keeps its standalone page ("Open full page").
 */
export function ClassContentSplit({
  items,
  bodies,
  timeZone,
}: {
  items: SplitItem[];
  bodies: Record<string, ReactNode>;
  timeZone: string;
}) {
  const [selected, setSelected] = useState<string>(() => (items.find((i) => !i.done) ?? items[0])?.id ?? '');
  const [done, setDone] = useState<ReadonlySet<string>>(() => new Set(items.filter((i) => i.done).map((i) => i.id)));
  const [busy, setBusy] = useState(false);
  const viewerRef = useRef<HTMLDivElement>(null);
  const item = items.find((i) => i.id === selected);
  const [now] = useState(() => Date.now());

  useEffect(() => {
    if (!item || item.type === 'quiz' || done.has(item.id)) return;
    void setProgressAction({ itemId: item.id, status: 'opened' });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per selected item
  }, [item?.id]);

  const pick = (id: string) => {
    setSelected(id);
    if (window.matchMedia('(max-width: 1023px)').matches) {
      requestAnimationFrame(() => viewerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    }
  };

  const complete = async () => {
    if (!item) return;
    setBusy(true);
    const res = await setProgressAction({ itemId: item.id, status: 'done' });
    setBusy(false);
    if (!res.ok) return void toast.error("Couldn't mark it as done", { description: res.error.message });
    setDone((cur) => new Set(cur).add(item.id));
    toast.success('Marked as done');
  };

  const dueBadge = (it: SplitItem) => {
    if (!it.dueAt) return null;
    const isDone = done.has(it.id);
    const due = new Date(it.dueAt).getTime();
    const late = !isDone && due < now;
    const soon = !isDone && !late && due - now < 2 * 86_400_000;
    return (
      <Badge size="sm" tone={late ? 'danger' : soon ? 'warning' : 'neutral'} icon={<Clock aria-hidden className="size-3.5" />}>
        {late ? 'Overdue · ' : 'Due '}
        {formatDateTime(it.dueAt, { timeZone })}
      </Badge>
    );
  };

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(240px,320px)_minmax(0,1fr)]" data-testid="class-content-split">
      <ul className="grid gap-2 lg:sticky lg:top-[calc(var(--topbar-h)+16px)] lg:max-h-[calc(100dvh-var(--topbar-h)-48px)] lg:overflow-y-auto lg:pe-1" aria-label="Shared for this class">
        {items.map((it) => {
          const on = it.id === selected;
          const isDone = done.has(it.id);
          return (
            <li key={it.id}>
              <button
                type="button"
                aria-current={on ? 'true' : undefined}
                onClick={() => pick(it.id)}
                className={cn(
                  'grid w-full gap-1.5 rounded-md border bg-surface p-3 text-left transition-colors focus-visible:focus-ring',
                  on ? 'border-accent ring-1 ring-accent' : 'border-line hover:border-line-strong',
                )}
              >
                <span className="flex flex-wrap items-center gap-1.5">
                  <ContentTypeBadge type={it.type} />
                  {it.level}
                  <span className="grow" />
                  {isDone ? (
                    <Badge size="sm" tone="success" icon={<CheckCircle2 aria-hidden className="size-3.5" />}>
                      Done
                    </Badge>
                  ) : null}
                </span>
                <b className="text-small text-ink">{it.title}</b>
                {dueBadge(it) && <span className="flex flex-wrap gap-1.5">{dueBadge(it)}</span>}
              </button>
            </li>
          );
        })}
      </ul>

      {item && (
        <div ref={viewerRef} className="min-w-0 scroll-mt-[calc(var(--topbar-h)+12px)]">
          <Card>
            <div className="grid gap-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="grid min-w-0 gap-1.5">
                  <h2 className="text-h3 text-ink">{item.title}</h2>
                  <span className="flex flex-wrap items-center gap-1.5">
                    <ContentTypeBadge type={item.type} />
                    {item.level}
                    {dueBadge(item)}
                  </span>
                </div>
                <Button asChild size="sm" variant="ghost" iconLeft={<ExternalLink aria-hidden />}>
                  <NextLink href={item.href}>Open full page</NextLink>
                </Button>
              </div>
              {item.message && (
                <p className="flex gap-2 rounded-md bg-surface-2 px-3 py-2 text-small text-ink-2">
                  <MessageSquareQuote aria-hidden className="mt-0.5 size-4 shrink-0 text-ink-3" />
                  <span>
                    <b className="text-ink">{item.teacherName}:</b> “{item.message}”
                  </span>
                </p>
              )}
              <div key={item.id}>{bodies[item.id]}</div>
              {item.type !== 'quiz' &&
                (done.has(item.id) ? (
                  <p className="flex items-center gap-2 text-small text-success">
                    <CheckCircle2 aria-hidden className="size-4" /> Completed. You can come back to it any time to revise.
                  </p>
                ) : (
                  <div className="flex flex-wrap items-center gap-3 max-sm:[&>button]:w-full">
                    <Button variant="primary" iconLeft={<Check aria-hidden />} loading={busy} onClick={() => void complete()}>
                      {item.type === 'file' || item.type === 'link' ? 'Mark as done' : 'Mark as complete'}
                    </Button>
                    <span className="text-small text-ink-3">Your teacher sees when you finish it.</span>
                  </div>
                ))}
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
