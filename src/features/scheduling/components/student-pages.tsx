import 'server-only';
import { Suspense } from 'react';
import { notFound } from 'next/navigation';
// eslint-disable-next-line no-restricted-imports -- student_portal's public UI entry (see src/features/student_portal/ui.ts)
import { ClassProgressMeter } from '@/features/student_portal/ui';
import { CalendarDays } from 'lucide-react';
import { Card, EmptyState, Grid, Page, PageHeader, Section } from '@/components/ui';
import { isAppError } from '@/lib/errors';
import { addDays } from '@/lib/dates';
import type { FeatureKey } from '@/lib/features/keys';
import { getClass, listStudentClasses, loadStudentClassRow } from '../server/queries';
import { studentPageContext } from '../server/page-data';
import { ClassPage } from './class-page';
import { FeatureOffPage } from './feature-off';
import { StudentClassCard } from './student-class-card';

/** /learn/classes */
export async function StudentClassesPage() {
  const ctx = await studentPageContext('/learn/classes');
  if (!ctx.features.has('scheduling')) return <FeatureOffPage feature="scheduling" audience="student" />;
  const now = new Date();
  const list = await listStudentClasses(ctx, { from: addDays(now, -180), to: addDays(now, 180) });
  const upcoming = list.filter((c) => c.phase === 'upcoming');
  const past = list
    .filter((c) => c.phase !== 'upcoming')
    .sort((a, b) => b.startsAt.getTime() - a.startsAt.getTime());
  return (
    <Page>
      <PageHeader
        title="Your classes"
        description="Upcoming classes with their join links, and everything from past classes."
      />
      {list.length === 0 ? (
        <Card>
          <EmptyState
            icon={<CalendarDays aria-hidden />}
            title="No classes yet"
            description="When your teacher schedules a class, it shows up here with the join link."
          />
        </Card>
      ) : (
        <>
          <Section title="Upcoming">
            {upcoming.length === 0 ? (
              <p className="text-small text-ink-3">No upcoming classes right now.</p>
            ) : (
              <Grid cols={2} gap="md">
                {upcoming.map((c) => (
                  <StudentClassCard key={c.id} c={c} timeZone={ctx.timeZone} rsvp={c.myRsvp} />
                ))}
              </Grid>
            )}
          </Section>
          {past.length > 0 && (
            <Section title="Past classes">
              <Grid cols={2} gap="md">
                {past.map((c) => (
                  <StudentClassCard key={c.id} c={c} timeZone={ctx.timeZone} />
                ))}
              </Grid>
            </Section>
          )}
        </>
      )}
    </Page>
  );
}

/** /learn/classes/[classId] — tabs come from the class teacher's student-side features. */
export async function StudentClassPage({ classId, tab }: { classId: string; tab: string | undefined }) {
  const ctx = await studentPageContext(`/learn/classes/${classId}`);
  let loaded: { c: Awaited<ReturnType<typeof getClass>>; features: ReadonlySet<FeatureKey> } | 'off';
  try {
    const { studentFeatures } = await loadStudentClassRow(ctx, classId);
    loaded = { c: await getClass(ctx, classId), features: studentFeatures };
  } catch (error) {
    if (isAppError(error) && error.code === 'NOT_FOUND') notFound();
    if (isAppError(error) && error.code === 'FEATURE_DISABLED') loaded = 'off';
    else throw error;
  }
  if (loaded === 'off') return <FeatureOffPage feature="scheduling" audience="student" />;
  return (
    <ClassPage
      c={loaded.c}
      audience="student"
      features={loaded.features}
      requestedTab={tab}
      viewerTimeZone={ctx.timeZone}
      subjects={null}
      studentHeader={
        loaded.c.status === 'cancelled' ? undefined : (
          <Suspense fallback={null}>
            <ClassProgressMeter
              ctx={ctx}
              c={{ classId: loaded.c.id, orgId: loaded.c.orgId, teacherId: loaded.c.teacherId }}
            />
          </Suspense>
        )
      }
    />
  );
}
