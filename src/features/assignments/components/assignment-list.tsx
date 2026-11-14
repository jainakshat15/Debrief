'use client';

import { FileText, Plus, Video } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import {
  Badge,
  Button,
  Chip,
  Cluster,
  DataTable,
  DifficultyBadge,
  EmptyState,
  Link,
  Meter,
  Stack,
  type ColumnDef,
} from '@/components/ui';
import { clip, plural } from './format';

export interface AssignmentListRow {
  id: string;
  title: string;
  status: 'draft' | 'published' | 'closed';
  difficulty: 'easy' | 'medium' | 'hard' | 'mixed' | null;
  files: number;
  classId: string | null;
  classTitle: string | null;
  topics: string[];
  audience: string[];
  assigned: number;
  handedIn: number;
  toGrade: number;
  regrade: number;
  missing: number;
  dueLabel: string | null;
  dueAt: string | null;
  pastDue: boolean;
  marks: number;
}

type Filter = { kind: 'all' } | { kind: 'grade' } | { kind: 'unlinked' } | { kind: 'class'; classId: string };

function sameFilter(a: Filter, b: Filter) {
  return a.kind === b.kind && (a.kind !== 'class' || (b.kind === 'class' && a.classId === b.classId));
}

export function AssignmentList({ rows }: { rows: AssignmentListRow[] }) {
  const router = useRouter();
  const [filter, setFilter] = useState<Filter>({ kind: 'all' });
  const toGradeCount = rows.filter((r) => r.toGrade + r.regrade > 0).length;
  const classes = useMemo(() => {
    const seen = new Map<string, string>();
    for (const r of rows) if (r.classId && r.classTitle) seen.set(r.classId, r.classTitle);
    return [...seen.entries()];
  }, [rows]);

  const shown = rows.filter((r) => {
    switch (filter.kind) {
      case 'all':
        return true;
      case 'grade':
        return r.toGrade + r.regrade > 0;
      case 'unlinked':
        return !r.classId;
      case 'class':
        return r.classId === filter.classId;
    }
  });

  const columns: ColumnDef<AssignmentListRow>[] = [
    {
      id: 'title',
      header: 'Assignment',
      sortValue: (r) => r.title.toLowerCase(),
      cell: (r) => (
        <Stack gap="xs">
          <Cluster gap="sm">
            <span className="font-semibold text-ink">{r.title}</span>
            {r.difficulty && <DifficultyBadge level={r.difficulty} />}
            {r.status === 'draft' && <Badge tone="warning">Draft</Badge>}
            {r.status === 'closed' && <Badge tone="neutral">Closed</Badge>}
          </Cluster>
          <span className="text-small text-ink-3">{r.files ? plural(r.files, 'file') : 'Instructions only'}</span>
        </Stack>
      ),
    },
    {
      id: 'class',
      header: 'Class and topics',
      cell: (r) => (
        <Stack gap="xs">
          {r.classTitle ? (
            <span className="font-semibold text-ink-2">{clip(r.classTitle, 34)}</span>
          ) : (
            <span className="text-ink-3">No class</span>
          )}
          {r.topics.length ? (
            <Cluster gap="xs">
              {r.topics.slice(0, 3).map((t) => (
                <Badge key={t} tone="neutral" size="sm">
                  {t}
                </Badge>
              ))}
              {r.topics.length > 3 ? <span className="text-caption text-ink-3">+{r.topics.length - 3}</span> : null}
            </Cluster>
          ) : null}
        </Stack>
      ),
    },
    {
      id: 'students',
      header: 'Students',
      cell: (r) => (
        <Stack gap="xs">
          <span className="text-small text-ink-2">{r.audience.join(', ') || '—'}</span>
          <span className="text-small text-ink-3">{plural(r.assigned, 'student')}</span>
        </Stack>
      ),
    },
    {
      id: 'deadline',
      header: 'Deadline',
      sortValue: (r) => r.dueAt ?? '9999',
      cell: (r) =>
        r.dueLabel ? (
          <Cluster gap="sm">
            <span className="text-small text-ink-2">{r.dueLabel}</span>
            {r.pastDue && (
              <Badge tone="danger" title="The deadline has passed.">
                Past due
              </Badge>
            )}
          </Cluster>
        ) : (
          <span className="text-ink-3">No deadline</span>
        ),
    },
    { id: 'marks', header: 'Marks', align: 'right', sortValue: (r) => r.marks, cell: (r) => r.marks },
    {
      id: 'submissions',
      header: 'Submissions',
      sortValue: (r) => r.toGrade + r.regrade,
      cell: (r) =>
        r.status === 'draft' ? (
          <span className="text-small text-ink-3">Not shared yet</span>
        ) : (
          <Stack gap="xs" className="min-w-[150px]">
            <span className="text-small text-ink-2">
              {r.toGrade + r.regrade > 0 && (
                <strong className="text-warning">{r.toGrade + r.regrade} to grade · </strong>
              )}
              {r.handedIn}/{r.assigned} handed in
            </span>
            <Meter
              label={`${r.title}: handed in`}
              hideLabel
              size="sm"
              value={r.handedIn}
              max={Math.max(1, r.assigned)}
              valueText={`${r.handedIn} of ${r.assigned}`}
            />
          </Stack>
        ),
    },
  ];

  const chip = (f: Filter, label: string) => (
    <Chip key={label} selected={sameFilter(filter, f)} onClick={() => setFilter(f)}>
      {label}
    </Chip>
  );

  return (
    <Stack gap="md">
      <Cluster gap="sm" role="group" aria-label="Filter assignments">
        {chip({ kind: 'all' }, `All · ${rows.length}`)}
        {toGradeCount > 0 && chip({ kind: 'grade' }, `To grade · ${toGradeCount}`)}
        {chip({ kind: 'unlinked' }, 'Not linked to a class')}
        {classes.map(([id, title]) => (
          <Chip
            key={id}
            icon={<Video aria-hidden />}
            selected={filter.kind === 'class' && filter.classId === id}
            onClick={() => setFilter({ kind: 'class', classId: id })}
          >
            {clip(title, 30)}
          </Chip>
        ))}
      </Cluster>
      <DataTable
        data={shown}
        columns={columns}
        getRowId={(r) => r.id}
        getRowLabel={(r) => r.title}
        caption="Assignments"
        captionHidden
        onRowClick={(r) => router.push(`/teach/assignments/${r.id}`)}
        emptyState={
          <EmptyState
            icon={<FileText aria-hidden />}
            title="No assignments here yet."
            description={
              rows.length
                ? 'Try another filter.'
                : 'Create an assignment and share it with a batch. Students hand in a typed answer, files, or both.'
            }
            action={
              rows.length ? (
                <Button variant="secondary" onClick={() => setFilter({ kind: 'all' })}>
                  Show all assignments
                </Button>
              ) : (
                <Button asChild variant="primary" iconLeft={<Plus aria-hidden />}>
                  <Link href="/teach/assignments/new" variant="plain">
                    New assignment
                  </Link>
                </Button>
              )
            }
          />
        }
      />
    </Stack>
  );
}
