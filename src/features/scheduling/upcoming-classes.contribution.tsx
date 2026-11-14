import NextLink from 'next/link';
import { connection } from 'next/server';
import { CalendarDays } from 'lucide-react';
import { Button, Card, EmptyState, Section, Stack } from '@/components/ui';
import { getStudentContext } from '@/lib/context';
import { addDays } from '@/lib/dates';
import type { StudentHomeWidgetProps } from '@/lib/features/types';
import { StudentClassCard } from './components/student-class-card';
import { listStudentClasses } from './server/queries';

/** Student home: "Your classes" — the next upcoming classes, then the latest past ones. */
export default async function UpcomingClassesWidget(_props: StudentHomeWidgetProps) {
  await connection();
  const ctx = await getStudentContext();
  const now = new Date();
  const list = await listStudentClasses(ctx, { from: addDays(now, -30), to: addDays(now, 60) });
  const upcoming = list.filter((c) => c.phase === 'upcoming').slice(0, 3);
  const recent = list
    .filter((c) => c.phase !== 'upcoming' && c.status !== 'cancelled')
    .sort((a, b) => b.startsAt.getTime() - a.startsAt.getTime())
    .slice(0, Math.max(0, 5 - upcoming.length));
  return (
    <Section
      title="Your classes"
      actions={
        <Button asChild size="sm" variant="ghost">
          <NextLink href="/learn/classes">All classes</NextLink>
        </Button>
      }
    >
      {upcoming.length + recent.length === 0 ? (
        <Card>
          <EmptyState size="compact" icon={<CalendarDays aria-hidden />} title="No classes yet" description="When your teacher schedules a class, it shows up here with the join link." />
        </Card>
      ) : (
        <Stack gap="sm">
          {[...upcoming, ...recent].map((c) => (
            <StudentClassCard key={c.id} c={c} timeZone={ctx.timeZone} rsvp={c.myRsvp} />
          ))}
        </Stack>
      )}
    </Section>
  );
}
