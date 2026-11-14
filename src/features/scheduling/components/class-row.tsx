import NextLink from 'next/link';
import { ChevronRight } from 'lucide-react';
import { AvatarGroup, cn } from '@/components/ui';
import type { ClassSummary } from '../server/queries';
import { BatchChips, ClassStatusBadge, DateBlock, PLATFORM_LABEL, syllabusCrumb } from './class-bits';

export type ClassRowData = Pick<
  ClassSummary,
  | 'id'
  | 'title'
  | 'status'
  | 'phase'
  | 'startsAt'
  | 'durationMin'
  | 'timeZone'
  | 'subject'
  | 'chapter'
  | 'batches'
  | 'studentCount'
  | 'meetingPlatform'
  | 'recordingSource'
> & { studentNames?: string[] };

const SOURCE_LABEL: Record<string, string> = {
  bot: 'Scheduled in Debrief',
  link: 'Recorded from a meeting link',
  upload: 'Uploaded recording',
};

/** One class in the Classes list: WHEN (date block), FOR WHOM (batches), WHAT (title, subject › chapter), status. */
export function ClassRow({ c, href, timeZone }: { c: ClassRowData; href: string; timeZone: string }) {
  const crumb = syllabusCrumb(c);
  const source = c.recordingSource
    ? SOURCE_LABEL[c.recordingSource]
    : c.meetingPlatform
      ? PLATFORM_LABEL[c.meetingPlatform]
      : 'Scheduled in Debrief';
  return (
    <li className="border-b border-line last:border-b-0">
      <NextLink
        href={href}
        className={cn(
          'group grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 px-4 py-3 hover:bg-surface-2 focus-visible:focus-ring-inset',
          'max-sm:grid-cols-[auto_minmax(0,1fr)] max-sm:items-start max-sm:px-3',
        )}
      >
        <DateBlock startsAt={c.startsAt} timeZone={timeZone} />
        <div className="grid min-w-0 gap-1">
          <div className="flex flex-wrap gap-1.5">
            <BatchChips batches={c.batches} />
          </div>
          <span className="font-display text-h4 text-ink group-hover:text-accent-ink">{c.title}</span>
          <span className="text-small text-ink-3">
            {[crumb, source, `${c.durationMin} min`].filter(Boolean).join(' · ')}
          </span>
          <div className="hidden flex-wrap items-center gap-2 max-sm:flex">
            {c.studentNames && c.studentNames.length > 0 && (
              <AvatarGroup people={c.studentNames.map((name) => ({ name }))} size="sm" max={4} />
            )}
            <span className="text-caption text-ink-3">
              {c.studentCount} student{c.studentCount === 1 ? '' : 's'}
            </span>
            <ClassStatusBadge status={c.status} upcoming={c.phase !== 'past'} />
          </div>
        </div>
        <div className="flex items-center gap-6 max-sm:hidden">
          <div className="grid justify-items-start gap-1">
            {c.studentNames && c.studentNames.length > 0 && (
              <AvatarGroup people={c.studentNames.map((name) => ({ name }))} size="sm" max={4} />
            )}
            <span className="text-small text-ink-3">
              {c.studentCount} student{c.studentCount === 1 ? '' : 's'}
            </span>
          </div>
          <div className="flex w-40 items-center justify-end gap-2">
            <ClassStatusBadge status={c.status} upcoming={c.phase !== 'past'} />
            <ChevronRight aria-hidden className="size-4 text-ink-3" />
          </div>
        </div>
      </NextLink>
    </li>
  );
}
