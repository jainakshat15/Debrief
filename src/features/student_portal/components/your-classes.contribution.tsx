import { CalendarDays, Video } from 'lucide-react';
import { Avatar, Badge, Button, Card, CardHeader, Chip, EmptyState, Link } from '@/components/ui';
import { getStudentContext } from '@/lib/context';
import { formatDateTime } from '@/lib/dates';
import type { StudentHomeWidgetProps } from '@/lib/features/types';
import { portalOwners, upcomingClasses } from '../server/home';

/** "Your classes": the next classes in the student's batches (when, batch, teacher, join link). */
export default async function YourClasses(_props: StudentHomeWidgetProps) {
  const ctx = await getStudentContext();
  if ((await portalOwners(ctx, 'scheduling')).length === 0) return null;
  const list = await upcomingClasses(ctx);
  return (
    <Card data-widget="student_portal.your-classes">
      <CardHeader
        title="Your classes"
        info="Classes in your batches: what is coming up in the next two weeks, then the last month. Open a class for its recording, summary and work."
        actions={
          <Button asChild size="sm" variant="ghost">
            <Link href="/learn/calendar" variant="plain">
              Calendar
            </Link>
          </Button>
        }
      />
      {list.length === 0 ? (
        <EmptyState
          size="compact"
          icon={<CalendarDays />}
          title="No classes yet"
          description="When your teacher schedules a class for your batch, it shows up here with the join link."
        />
      ) : (
        <ul role="list" className="grid gap-2.5">
          {list.map((c) => {
            const live = c.live;
            return (
              <li key={c.id} className="grid gap-2 rounded-md border border-line p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Badge tone={live ? 'danger' : c.upcoming ? 'info' : 'neutral'} dot={live ? 'pulse' : undefined}>
                    {live
                      ? 'Live now'
                      : `${c.upcoming ? 'Upcoming · ' : ''}${formatDateTime(c.startsAt, { timeZone: ctx.timeZone })}`}
                  </Badge>
                  <span className="text-caption text-ink-3">{c.durationMin} min</span>
                </div>
                <Link href={`/learn/classes/${c.id}`} variant="plain" className="font-display text-h4 text-ink">
                  {c.title}
                </Link>
                <div className="flex flex-wrap items-center gap-2">
                  {c.batchNames.map((b) => (
                    <Chip key={b} tone="accent">
                      {b}
                    </Chip>
                  ))}
                  <span className="inline-flex items-center gap-1.5 text-small text-ink-2">
                    <Avatar name={c.teacherName} size="xs" decorative />
                    {c.teacherName}
                  </span>
                </div>
                {c.meetingUrl && c.upcoming && (
                  <Button asChild size="sm" variant={live ? 'primary' : 'secondary'} className="justify-self-start">
                    <a href={c.meetingUrl} target="_blank" rel="noopener noreferrer">
                      <Video aria-hidden /> Join class
                    </a>
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
