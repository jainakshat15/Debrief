import { CheckCircle2, CircleDot, Clock, FileText, ListChecks, NotebookText } from 'lucide-react';
import NextLink from 'next/link';
import { Badge, Card, InfoTip, cn } from '@/components/ui';
import { formatDateTime } from '@/lib/dates';
import type { DueItem } from '../server/due';

const ICON = {
  assignment: FileText,
  content: NotebookText,
  quiz: CircleDot,
  todo: ListChecks,
} as const;

const KIND = { assignment: 'Assignment', content: 'Content', quiz: 'Quiz', todo: 'To-do' } as const;

/**
 * Student Summary tab: everything shared for this class that has a due date, above the player (prototype
 * `student/30-summary.js` status strip: due chip per item, overdue in red, due within two days in amber).
 */
export function DueStrip({ items, timeZone, now = new Date() }: { items: DueItem[]; timeZone: string; now?: Date }) {
  if (items.length === 0) return null;
  const open = items.filter((i) => !i.done).length;
  return (
    <Card padding="sm" data-testid="due-strip" aria-label="Due for this class">
      <div className="grid gap-2">
        <span className="flex items-center gap-1 text-small font-semibold text-ink">
          Due for this class
          <span className="font-normal text-ink-3">
            · {open ? `${open} to do` : 'all done'}
          </span>
          <InfoTip label="Due for this class">
            Work, content and to-dos your teacher shared for this class that have a due date. Finished items are ticked.
          </InfoTip>
        </span>
        <ul className="flex flex-wrap gap-2">
          {items.map((it) => {
            const Icon = ICON[it.kind];
            const due = new Date(it.dueAt);
            const late = !it.done && due.getTime() < now.getTime();
            const soon = !it.done && !late && due.getTime() - now.getTime() < 2 * 86_400_000;
            const body = (
              <>
                <Icon aria-hidden className="size-4 shrink-0 text-ink-3" />
                <span className="grid min-w-0">
                  <span className="truncate text-small font-medium text-ink">{it.title}</span>
                  <span className="text-caption text-ink-3">{KIND[it.kind]}</span>
                </span>
                {it.done ? (
                  <Badge tone="success" size="sm" icon={<CheckCircle2 aria-hidden className="size-3.5" />}>
                    Done
                  </Badge>
                ) : (
                  <Badge tone={late ? 'danger' : soon ? 'warning' : 'neutral'} size="sm" icon={<Clock aria-hidden className="size-3.5" />}>
                    {late ? 'Overdue · ' : 'Due '}
                    {formatDateTime(due, { timeZone })}
                  </Badge>
                )}
              </>
            );
            const cls = cn(
              'flex max-w-full min-w-0 items-center gap-2 rounded-md border border-line bg-surface px-2.5 py-1.5 max-sm:w-full',
              it.href && 'hover:bg-surface-2 focus-visible:focus-ring',
            );
            return (
              <li key={`${it.kind}:${it.id}`} className="min-w-0 max-sm:w-full">
                {it.href ? (
                  <NextLink href={it.href} className={cls}>
                    {body}
                  </NextLink>
                ) : (
                  <span className={cls}>{body}</span>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </Card>
  );
}
