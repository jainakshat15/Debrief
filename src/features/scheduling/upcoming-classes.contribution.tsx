import NextLink from 'next/link';
import { connection } from 'next/server';
import { CalendarDays } from 'lucide-react';
import { Button, Card, EmptyState, Section, Stack } from '@/components/ui';
import { portalOwners } from '@/features/student_portal';
import { getStudentContext } from '@/lib/context';
import { addDays } from '@/lib/dates';
import type { StudentHomeWidgetProps } from '@/lib/features/types';
import { StudentClassCard } from './components/student-class-card';
import { homeClasses } from './lib/home-classes';
import { listStudentClasses } from './server/queries';

/**
 * Student home: "Your classes" — the only classes block on /learn (as in the prototype, next to "Due next").
 * Live and upcoming classes first (soonest first), then the latest past ones. Only classes of teachers who have
 * `scheduling` (student side) **and** the student portal on; hidden when no teacher has both.
 */
export default async function UpcomingClassesWidget(_props: StudentHomeWidgetProps) {
  await connection();
  const ctx = await getStudentContext();
  const owners = await portalOwners(ctx, 'scheduling');
  if (owners.length === 0) return null;
  const now = new Date();
  const all = await listStudentClasses(ctx, { from: addDays(now, -30), to: addDays(now, 60) });
  const shown = homeClasses(all, owners);
  return (
    <Section
      data-widget="scheduling.upcoming-classes"
      title="Your classes"
      titleAs="h3"
      actions={
        <Button asChild size="sm" variant="ghost">
          <NextLink href="/learn/classes">All classes</NextLink>
        </Button>
      }
    >
      {shown.length === 0 ? (
        <Card>
          <EmptyState
            size="compact"
            icon={<CalendarDays aria-hidden />}
            title="No classes yet"
            description="When your teacher schedules a class, it shows up here with the join link."
          />
        </Card>
      ) : (
        <Stack gap="sm">
          {shown.map((c) => (
            <StudentClassCard key={c.id} c={c} timeZone={ctx.timeZone} rsvp={c.myRsvp} />
          ))}
        </Stack>
      )}
    </Section>
  );
}
