import { BookOpen, Users } from 'lucide-react';
import { Chip, StatusBadge, type CalendarTone, type Tone } from '@/components/ui';
import { formatTime } from '@/lib/dates';

/** Small presentational pieces shared by class lists, headers and calendars (no hooks: server or client). */

export const BATCH_TONE: Record<string, Tone> = {
  accent: 'accent',
  blue: 'info',
  violet: 'neutral',
  amber: 'warning',
  red: 'danger',
  green: 'success',
};

export const BATCH_CAL_TONE: Record<string, CalendarTone> = {
  accent: 'data-1',
  blue: 'data-2',
  violet: 'data-3',
  amber: 'data-4',
  red: 'data-5',
  green: 'data-6',
};

export function BatchChips({ batches }: { batches: readonly { id: string; name: string; color: string }[] }) {
  if (batches.length === 0) return <Chip>No batch</Chip>;
  return (
    <>
      {batches.map((b) => (
        <Chip key={b.id} tone={BATCH_TONE[b.color] ?? 'accent'} icon={<Users aria-hidden />}>
          {b.name}
        </Chip>
      ))}
    </>
  );
}

export function syllabusCrumb(c: { subject: { name: string } | null; chapter: { name: string } | null }) {
  return [c.subject?.name, c.chapter?.name].filter(Boolean).join(' › ');
}

export function SyllabusChip({
  subject,
  chapter,
}: {
  subject: { name: string } | null;
  chapter: { name: string } | null;
}) {
  const crumb = syllabusCrumb({ subject, chapter });
  if (!crumb) return null;
  return (
    <Chip tone="info" icon={<BookOpen aria-hidden />}>
      {crumb}
    </Chip>
  );
}

/** "NOV / 14 / Sat 8:00 PM" date block leading every class row. */
export function DateBlock({ startsAt, timeZone }: { startsAt: Date; timeZone: string }) {
  const month = new Intl.DateTimeFormat('en-IN', { month: 'short', timeZone }).format(startsAt);
  const day = new Intl.DateTimeFormat('en-IN', { day: 'numeric', timeZone }).format(startsAt);
  const weekday = new Intl.DateTimeFormat('en-IN', { weekday: 'short', timeZone }).format(startsAt);
  return (
    <div className="grid w-[5.75rem] shrink-0 justify-items-center gap-0.5 rounded-sm bg-surface-2 px-2 py-2 text-center">
      <span className="eyebrow">{month}</span>
      <span className="font-display text-h2 leading-none text-ink tabular">{day}</span>
      <span className="whitespace-nowrap text-[0.7rem] text-ink-3">
        {weekday} {formatTime(startsAt, { timeZone })}
      </span>
    </div>
  );
}

const STATUS_MAP = {
  needs_review: { label: 'Needs review', tone: 'warning' as const },
  completed: { label: 'Completed', tone: 'neutral' as const },
  bot_joining: { label: 'Bot joining', tone: 'info' as const },
};

const PREPARING = new Set(['bot_joining', 'recording', 'processing', 'needs_review']);

export function ClassStatusBadge({
  status,
  upcoming,
  audience = 'teacher',
}: {
  status: string;
  upcoming?: boolean;
  audience?: 'teacher' | 'student';
}) {
  if (status === 'scheduled' && upcoming === false)
    return <StatusBadge status="completed" label={audience === 'student' ? 'Done' : 'Not recorded'} />;
  // Students never see the teacher's review step.
  if (audience === 'student' && PREPARING.has(status))
    return <StatusBadge status="processing" label="Being prepared" />;
  if (audience === 'student' && status === 'completed')
    return <StatusBadge status="completed" label="Done" />;
  return <StatusBadge status={status} map={STATUS_MAP} />;
}

export const PLATFORM_LABEL: Record<string, string> = {
  google_meet: 'Google Meet',
  zoom: 'Zoom',
  teams: 'Microsoft Teams',
  webex: 'Webex',
  other: 'Meeting link',
};

export function timeRange(startsAt: Date, durationMin: number, timeZone: string) {
  return `${formatTime(startsAt, { timeZone })}–${formatTime(new Date(startsAt.getTime() + durationMin * 60_000), { timeZone })}`;
}

export function searchTextOf(
  c: {
    title: string;
    batches: { name: string }[];
    subject: { name: string } | null;
    chapter: { name: string } | null;
  },
  names: readonly string[],
) {
  return [c.title, syllabusCrumb(c), ...c.batches.map((b) => b.name), ...names].join(' ').toLowerCase();
}
