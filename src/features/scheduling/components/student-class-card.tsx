import NextLink from 'next/link';
import { Avatar, Badge, Card, cn } from '@/components/ui';
import { formatDateTime } from '@/lib/dates';
import type { ClassSummary } from '../server/queries';
import { BatchChips, ClassStatusBadge, syllabusCrumb } from './class-bits';

/** A class card for students ("Your classes"): when, title, batch, subject › chapter, teacher. */
export function StudentClassCard({
  c,
  timeZone,
  rsvp,
}: {
  c: ClassSummary;
  timeZone: string;
  rsvp?: 'pending' | 'accepted' | 'declined' | null;
}) {
  const live = c.phase === 'live';
  const upcoming = c.phase === 'upcoming';
  const crumb = syllabusCrumb(c);
  return (
    <Card variant="interactive" padding="md" asChild>
      <NextLink
        href={`/learn/classes/${c.id}`}
        className={cn('grid gap-2', c.status === 'cancelled' && 'opacity-75')}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          {live ? (
            <Badge tone="danger" dot="pulse">
              Live now · {formatDateTime(c.startsAt, { timeZone })}
            </Badge>
          ) : (
            <Badge tone={upcoming ? 'info' : 'neutral'}>
              {upcoming ? 'Upcoming · ' : ''}
              {formatDateTime(c.startsAt, { timeZone })}
            </Badge>
          )}
          {upcoming && rsvp === 'accepted' && <Badge tone="success">Going</Badge>}
          {upcoming && rsvp === 'declined' && <Badge tone="danger">Can’t make it</Badge>}
          {!upcoming && !live && <ClassStatusBadge status={c.status} upcoming={false} audience="student" />}
        </div>
        <span className="font-display text-h4 text-ink">{c.title}</span>
        <div className="flex flex-wrap items-center gap-1.5">
          <BatchChips batches={c.batches} />
          {crumb && <span className="text-small text-ink-3">{crumb}</span>}
        </div>
        <div className="flex items-center gap-2">
          <Avatar name={c.teacherName} size="xs" decorative />
          <span className="text-small text-ink-2">{c.teacherName}</span>
        </div>
      </NextLink>
    </Card>
  );
}
