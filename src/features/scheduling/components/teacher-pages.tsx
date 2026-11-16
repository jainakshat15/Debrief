import 'server-only';
import NextLink from 'next/link';
import { notFound } from 'next/navigation';
import { Calendar, ChevronRight, Sparkles } from 'lucide-react';
import { Button, Card, CardBody, Page, PageHeader } from '@/components/ui';
import { getContributions } from '@/features/registry';
import { isAppError } from '@/lib/errors';
import { isEnabled } from '@/lib/features';
import { formatDateTime } from '@/lib/dates';
import { getClass, listClasses } from '../server/queries';
import { loadScheduleFormData, teacherPageContext } from '../server/page-data';
import { BatchChips, searchTextOf, syllabusCrumb } from './class-bits';
import { ClassesBrowser } from './classes-browser';
import { ClassPage } from './class-page';
import { FeatureOffPage } from './feature-off';
import { ScheduleButton } from './schedule-class-dialog';

/** /teach/classes */
export async function TeacherClassesPage() {
  const ctx = await teacherPageContext('/teach/classes');
  if (!isEnabled(ctx, 'scheduling')) return <FeatureOffPage feature="scheduling" audience="teacher" />;
  const [classes, scheduleData, headerActions] = await Promise.all([
    listClasses(ctx),
    loadScheduleFormData(ctx),
    // Header buttons other features contribute (e.g. recording's "Record by link"), only for effective features.
    Promise.all(
      getContributions(ctx.features, 'classesHeaderActions').map(async (a) => ({
        id: a.id,
        Component: (await a.load()).default,
      })),
    ),
  ]);
  const toReview = classes.filter((c) => c.phase === 'to_review');
  // "5/6 attended" on classes that happened (cross-feature: only when attendance is on; loaded lazily so scheduling
  // keeps no static dependency on it).
  const attended = isEnabled(ctx, 'attendance')
    ? await (await import('@/features/attendance')).attendanceByClass(
        ctx,
        classes.filter((c) => c.phase !== 'upcoming').map((c) => c.id),
      )
    : null;
  return (
    <Page>
      <PageHeader
        title="Classes"
        description="Every class you've scheduled, recorded or uploaded, by batch and chapter."
        actions={
          <>
            <Button asChild iconLeft={<Calendar aria-hidden />}>
              <NextLink href="/teach/calendar">Calendar</NextLink>
            </Button>
            {headerActions.map(({ id, Component }) => (
              <Component key={id} orgId={ctx.orgId} teacherId={ctx.userId} />
            ))}
            <ScheduleButton data={scheduleData} />
          </>
        }
      />
      {toReview.length > 0 && (
        <Card variant="soft">
          <CardBody className="grid gap-3">
            <h2 className="flex items-center gap-2 font-display text-h3 text-ink">
              <Sparkles aria-hidden className="size-4 text-accent-ink" /> Classes to review
            </h2>
            <p className="text-small text-ink-2">
              These classes are processed. Answer a few quick questions, then Debrief writes the summary,
              action items and practice material.
            </p>
            <ul className="grid gap-2">
              {toReview.map((c) => (
                <li
                  key={c.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-line bg-surface p-3"
                >
                  <div className="grid min-w-0 gap-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <BatchChips batches={c.batches} />
                      <span className="font-display text-h4 text-ink">{c.title}</span>
                    </div>
                    <span className="text-small text-ink-3">
                      {[
                        formatDateTime(c.startsAt, { timeZone: ctx.timeZone }),
                        `${c.durationMin} min`,
                        syllabusCrumb(c) || 'No chapter yet',
                      ].join(' · ')}
                    </span>
                  </div>
                  <Button asChild variant="primary" size="sm" iconRight={<ChevronRight aria-hidden />}>
                    <NextLink href={`/teach/classes/${c.id}`}>Review class</NextLink>
                  </Button>
                </li>
              ))}
            </ul>
          </CardBody>
        </Card>
      )}
      <ClassesBrowser
        timeZone={ctx.timeZone}
        scheduleData={scheduleData}
        classes={classes.map((c) => ({
          id: c.id,
          title: c.title,
          status: c.status,
          phase: c.phase,
          startsAt: c.startsAt,
          durationMin: c.durationMin,
          timeZone: c.timeZone,
          subject: c.subject,
          chapter: c.chapter,
          batches: c.batches,
          studentCount: c.studentCount,
          studentNames: c.studentNames,
          attendance: attended?.get(c.id) ?? null,
          meetingPlatform: c.meetingPlatform,
          recordingSource: c.recordingSource,
          searchText: searchTextOf(c, c.studentNames),
        }))}
      />
    </Page>
  );
}

/** /teach/classes/[classId] */
export async function TeacherClassPage({ classId, tab }: { classId: string; tab: string | undefined }) {
  const ctx = await teacherPageContext(`/teach/classes/${classId}`);
  if (!isEnabled(ctx, 'scheduling')) return <FeatureOffPage feature="scheduling" audience="teacher" />;
  let c;
  try {
    c = await getClass(ctx, classId);
  } catch (error) {
    if (isAppError(error) && error.code === 'NOT_FOUND') notFound();
    throw error;
  }
  const subjects =
    c.canManage && isEnabled(ctx, 'syllabus')
      ? ((await loadScheduleFormData(ctx)).syllabus?.subjects ?? null)
      : null;
  return (
    <ClassPage
      c={c}
      audience="teacher"
      features={ctx.features}
      requestedTab={tab}
      viewerTimeZone={ctx.timeZone}
      subjects={subjects}
    />
  );
}
