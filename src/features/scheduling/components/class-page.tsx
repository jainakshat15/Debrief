import { after } from 'next/server';
import { Suspense, type ReactNode } from 'react';
import { CalendarDays, Clock, Link2, Upload, Users } from 'lucide-react';
import { EmptyState, Page, PageHeader, SkeletonCard } from '@/components/ui';
import type { FeatureKey } from '@/lib/features/keys';
import { DETAILS_TAB_SLUG, getClassTabs, pickClassTab } from '../class-tabs';
import { wallClock } from '../lib/recurrence';
import type { ClassDetail } from '../server/queries';
import { recordSummaryRead } from '../server/summary-read';
import { ClassActions } from './class-actions';
import { BatchChips, ClassStatusBadge, PLATFORM_LABEL, SyllabusChip, timeRange } from './class-bits';
import { ClassTabsShell } from './class-tabs-shell';
import type { SyllabusPickerData } from '@/features/syllabus';
import { getStudentContext } from '@/lib/context';
import { formatDateTime } from '@/lib/dates';
import { recallEnabled } from '@/lib/recall';
import { isSupportedMeetingUrl } from '@/lib/recall/meeting-url';

type PickerSubject = SyllabusPickerData['subjects'][number];

function googleCalendarUrl(c: ClassDetail) {
  const fmt = (d: Date) =>
    d
      .toISOString()
      .replace(/[-:]/g, '')
      .replace(/\.\d{3}/, '');
  const end = new Date(c.startsAt.getTime() + c.durationMin * 60_000);
  const q = new URLSearchParams({
    action: 'TEMPLATE',
    text: c.title,
    dates: `${fmt(c.startsAt)}/${fmt(end)}`,
    details: c.meetingUrl ? `Join: ${c.meetingUrl}` : c.title,
    ...(c.meetingUrl ? { location: c.meetingUrl } : {}),
  });
  return `https://calendar.google.com/calendar/render?${q.toString()}`;
}

/**
 * The class page shell (teacher and student): header with WHO and WHAT, then the tab bar from the registry.
 * `features` = teacher's effective features, or the class teacher's student-side features for students.
 */
export function ClassPage({
  c,
  audience,
  features,
  requestedTab,
  viewerTimeZone,
  subjects,
  studentHeader,
}: {
  c: ClassDetail;
  audience: 'teacher' | 'student';
  features: ReadonlySet<FeatureKey>;
  requestedTab: string | undefined;
  viewerTimeZone: string;
  subjects: PickerSubject[] | null;
  /** Student only: header aside (student_portal's "n of m done in this class" meter). */
  studentHeader?: ReactNode;
}) {
  const upcoming = c.phase === 'upcoming';
  const registered = getClassTabs(features, audience, { status: c.status });
  // Teachers: once a class happened its own tabs (Summary, Action items, Attendance, …) lead and the class details move
  // to the end, as in the prototype; upcoming classes keep Details first. Students keep Overview first (prototype
  // order Overview · Summary · …) and still open on Summary once the class happened (see pickClassTab).
  const tabs =
    upcoming || audience === 'student'
      ? registered
      : [
          ...registered.filter((t) => t.slug !== DETAILS_TAB_SLUG),
          ...registered.filter((t) => t.slug === DETAILS_TAB_SLUG),
        ];
  const active = pickClassTab(tabs, requestedTab, upcoming);
  const defaultTab = pickClassTab(tabs, null, upcoming);
  const wall = wallClock(c.startsAt, c.timeZone);
  const base = audience === 'teacher' ? '/teach/classes' : '/learn/classes';
  const Active = active?.component;

  return (
    <Page>
      <PageHeader
        backHref={base}
        backLabel="All classes"
        eyebrow={undefined}
        title={c.title}
        description={c.description ?? undefined}
        meta={
          <div className="grid gap-2">
            <div className="flex flex-wrap gap-1.5">
              <BatchChips batches={c.batches} />
              <SyllabusChip subject={c.subject} chapter={c.chapter} />
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-small text-ink-2">
              <span className="inline-flex items-center gap-1.5">
                <CalendarDays aria-hidden className="size-4 text-ink-3" />
                {formatDateTime(c.startsAt, { timeZone: viewerTimeZone })}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Clock aria-hidden className="size-4 text-ink-3" />
                {timeRange(c.startsAt, c.durationMin, viewerTimeZone)} · {c.durationMin} min
              </span>
              {c.recordingSource === 'link' || c.recordingSource === 'upload' || c.recordingSource === 'extension' ? (
                <span className="inline-flex items-center gap-1.5">
                  {c.recordingSource === 'link' ? (
                    <Link2 aria-hidden className="size-4 text-ink-3" />
                  ) : (
                    <Upload aria-hidden className="size-4 text-ink-3" />
                  )}
                  {c.recordingSource === 'link'
                    ? 'Recorded from a meeting link'
                    : c.recordingSource === 'extension'
                      ? 'Recorded with the class recorder'
                      : 'Uploaded recording'}
                </span>
              ) : (
                c.meetingPlatform && <span>{PLATFORM_LABEL[c.meetingPlatform]}</span>
              )}
              {audience === 'teacher' && (
                <span className="inline-flex items-center gap-1.5">
                  <Users aria-hidden className="size-4 text-ink-3" />
                  {c.studentCount} invited
                </span>
              )}
              {audience === 'student' && <span>with {c.teacherName}</span>}
              <ClassStatusBadge
                status={c.status}
                upcoming={upcoming || c.phase !== 'past'}
                audience={audience}
              />
            </div>
          </div>
        }
        actions={
          audience === 'teacher' && c.canManage ? (
            <ClassActions
              subjects={subjects}
              data={{
                id: c.id,
                title: c.title,
                description: c.description,
                meetingUrl: c.meetingUrl,
                aiContext: c.aiContext,
                subjectId: c.subject?.id ?? null,
                chapterId: c.chapter?.id ?? null,
                topicIds: c.plannedTopics.map((t) => t.id),
                date: wall.date,
                time: wall.time,
                durationMin: c.durationMin,
                timeZone: c.timeZone,
                upcoming: upcoming && c.status === 'scheduled',
                inSeries: Boolean(c.seriesId),
                googleCalendarUrl: googleCalendarUrl(c),
                canStartNow: c.status === 'scheduled' && c.notStarted,
                botWillJoin:
                  recallEnabled() &&
                  features.has('recording') &&
                  c.recordingSource === 'bot' &&
                  Boolean(c.meetingUrl && isSupportedMeetingUrl(c.meetingUrl)),
              }}
            />
          ) : audience === 'student' ? (
            studentHeader
          ) : undefined
        }
      />
      {tabs.length === 0 || !active || !Active ? (
        <EmptyState
          title="Nothing to show for this class yet"
          description="Sections appear here when the features that add them are turned on."
        />
      ) : (
        <ClassTabsShell
          tabs={tabs.map((t) => ({ slug: t.slug, label: t.label }))}
          active={active.slug}
          defaultSlug={defaultTab?.slug ?? active.slug}
        >
          {audience === 'student' && active.slug === 'summary' && (
            <Suspense fallback={null}>
              <SummaryRead classId={c.id} orgId={c.orgId} teacherId={c.teacherId} />
            </Suspense>
          )}
          <Suspense key={active.slug} fallback={<SkeletonCard label={`Loading ${active.label}`} />}>
            <LazyTab load={Active} classId={c.id} orgId={c.orgId} audience={audience} />
          </Suspense>
        </ClassTabsShell>
      )}
    </Page>
  );
}

/** Records (once) that a student opened a published summary — the teacher's Submissions grid shows it as "Read". */
async function SummaryRead(c: { classId: string; orgId: string; teacherId: string }) {
  const ctx = await getStudentContext();
  after(() => recordSummaryRead(ctx, { id: c.classId, orgId: c.orgId, teacherId: c.teacherId }));
  return null;
}

async function LazyTab({
  load,
  ...props
}: {
  load: NonNullable<ReturnType<typeof getClassTabs>[number]['component']>;
  classId: string;
  orgId: string;
  audience: 'teacher' | 'student';
}) {
  const { default: Component } = await load();
  return <Component {...props} />;
}
