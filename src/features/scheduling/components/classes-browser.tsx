'use client';

import { useMemo, useState } from 'react';
import { CalendarPlus, ListFilter, Video } from 'lucide-react';
import { Button, Card, Chip, EmptyState, InfoTip, SearchInput, Select } from '@/components/ui';
import type { ClassPhase } from '../lib/status';
import { ClassRow, type ClassRowData } from './class-row';
import { ScheduleClassDialog, type ScheduleFormData } from './schedule-class-dialog';

type StatusFilter = 'all' | 'upcoming' | 'to_review' | 'live' | 'past' | 'cancelled';

const STATUS_CHIPS: { value: StatusFilter; label: string; tip?: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'upcoming', label: 'Upcoming', tip: 'Scheduled classes that haven’t ended yet.' },
  {
    value: 'to_review',
    label: 'Needs review',
    tip: 'Processed classes waiting for your quick review before anything is shared.',
  },
  { value: 'live', label: 'Processing', tip: 'Being recorded or processed right now.' },
  { value: 'past', label: 'Past', tip: 'Classes that already happened.' },
  { value: 'cancelled', label: 'Cancelled' },
];

const ALL = 'all';

/** The Classes list: search, batch / subject / chapter filters, status chips, grouped Upcoming then Past. */
export function ClassesBrowser({
  classes,
  timeZone,
  scheduleData,
}: {
  classes: (ClassRowData & { searchText: string })[];
  timeZone: string;
  scheduleData: ScheduleFormData;
}) {
  const [q, setQ] = useState('');
  const [batch, setBatch] = useState(ALL);
  const [subject, setSubject] = useState(ALL);
  const [chapter, setChapter] = useState(ALL);
  const [status, setStatus] = useState<StatusFilter>('all');
  const [scheduleOpen, setScheduleOpen] = useState(false);

  const batches = useMemo(() => {
    const m = new Map<string, string>();
    for (const c of classes) for (const b of c.batches) m.set(b.id, b.name);
    return [...m].sort((a, b) => a[1].localeCompare(b[1]));
  }, [classes]);
  const subjects = useMemo(() => {
    const m = new Map<string, string>();
    for (const c of classes) if (c.subject) m.set(c.subject.id, c.subject.name);
    return [...m];
  }, [classes]);
  const chapters = useMemo(() => {
    const m = new Map<string, string>();
    for (const c of classes) if (c.subject?.id === subject && c.chapter) m.set(c.chapter.id, c.chapter.name);
    return [...m];
  }, [classes, subject]);

  const matchesBase = (c: (typeof classes)[number]) =>
    (batch === ALL || c.batches.some((b) => b.id === batch)) &&
    (subject === ALL || c.subject?.id === subject) &&
    (chapter === ALL || c.chapter?.id === chapter) &&
    (!q.trim() || c.searchText.includes(q.trim().toLowerCase()));
  const base = classes.filter(matchesBase);
  const phaseOf = (p: ClassPhase): StatusFilter => p;
  const shown = base.filter((c) => status === 'all' || phaseOf(c.phase) === status);
  const count = (s: StatusFilter) => (s === 'all' ? base.length : base.filter((c) => c.phase === s).length);

  const upcoming = shown
    .filter((c) => c.phase === 'upcoming')
    .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
  const past = shown
    .filter((c) => c.phase !== 'upcoming')
    .sort((a, b) => b.startsAt.getTime() - a.startsAt.getTime());
  const filtered = q || batch !== ALL || subject !== ALL || status !== 'all';
  const clear = () => {
    setQ('');
    setBatch(ALL);
    setSubject(ALL);
    setChapter(ALL);
    setStatus('all');
  };

  if (classes.length === 0)
    return (
      <Card>
        <EmptyState
          icon={<Video aria-hidden />}
          title="No classes yet"
          description="Schedule your first class. Students get an invite with the link, and it shows up on your calendar."
          action={
            <Button
              variant="primary"
              iconLeft={<CalendarPlus aria-hidden />}
              onClick={() => setScheduleOpen(true)}
            >
              Schedule a class
            </Button>
          }
        />
        <ScheduleClassDialog data={scheduleData} open={scheduleOpen} onOpenChange={setScheduleOpen} />
      </Card>
    );

  return (
    <div className="grid gap-5">
      <div className="grid gap-3">
        <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)] gap-3 max-md:grid-cols-2">
          <div className="max-md:col-span-2">
            <SearchInput
              value={q}
              onValueChange={setQ}
              placeholder="Search classes, batches or students"
              label="Search classes"
            />
          </div>
          <Select
            aria-label="Batch"
            value={batch}
            onValueChange={setBatch}
            options={[
              { value: ALL, label: 'All batches' },
              ...batches.map(([value, label]) => ({ value, label })),
            ]}
          />
          <Select
            aria-label="Subject"
            value={subject}
            onValueChange={(v) => {
              setSubject(v);
              setChapter(ALL);
            }}
            options={[
              { value: ALL, label: 'All subjects' },
              ...subjects.map(([value, label]) => ({ value, label })),
            ]}
          />
          {subject !== ALL && (
            <Select
              aria-label="Chapter"
              value={chapter}
              onValueChange={setChapter}
              options={[
                { value: ALL, label: 'All chapters' },
                ...chapters.map(([value, label]) => ({ value, label })),
              ]}
            />
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Status">
          {STATUS_CHIPS.map((s) => (
            <span key={s.value} className="inline-flex items-center gap-0.5">
              <Chip selected={status === s.value} onClick={() => setStatus(s.value)}>
                {s.label} · {count(s.value)}
              </Chip>
            </span>
          ))}
          <InfoTip label="About these filters">
            Counts follow the search and the batch and subject filters.
          </InfoTip>
        </div>
      </div>
      <p className="sr-only" aria-live="polite">
        {shown.length} classes shown
      </p>
      {shown.length === 0 ? (
        <Card>
          <EmptyState
            icon={<ListFilter aria-hidden />}
            title="No classes match these filters"
            action={filtered ? <Button onClick={clear}>Clear filters</Button> : undefined}
          />
        </Card>
      ) : (
        <>
          <Group title="Upcoming" list={upcoming} timeZone={timeZone} />
          <Group title="Past classes" list={past} timeZone={timeZone} />
        </>
      )}
    </div>
  );
}

function Group({ title, list, timeZone }: { title: string; list: ClassRowData[]; timeZone: string }) {
  if (list.length === 0) return null;
  return (
    <section aria-label={title} className="grid gap-2">
      <div className="flex items-baseline justify-between">
        <h2 className="font-display text-h3 text-ink">{title}</h2>
        <span className="text-small text-ink-3">{list.length}</span>
      </div>
      <Card padding="none">
        <ul>
          {list.map((c) => (
            <ClassRow key={c.id} c={c} href={`/teach/classes/${c.id}`} timeZone={timeZone} />
          ))}
        </ul>
      </Card>
    </section>
  );
}
