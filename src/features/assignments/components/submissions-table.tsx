'use client';

import { CalendarClock, FileText, Users } from 'lucide-react';
import { useState } from 'react';
import {
  Avatar,
  Badge,
  Button,
  Chip,
  Cluster,
  DataTable,
  EmptyState,
  Link,
  Stack,
  type ColumnDef,
} from '@/components/ui';
import type { WorkState } from '../policy';
import { RemindButton } from './assignment-actions';
import { ExtendDeadlineDialog } from './extend-deadline-dialog';
import { WorkStateBadge } from './work-state-badge';

export interface SubmissionRowView {
  studentId: string;
  name: string;
  batches: string[];
  state: WorkState;
  late: boolean;
  submissionId: string | null;
  submittedAgo: string | null;
  submittedAt: string | null;
  files: { id: string; name: string }[];
  hasText: boolean;
  score: number | null;
  extendedDueLabel: string | null;
  extendedDueAt: string | null;
  regrade: boolean;
  /** A reminder about this assignment already went to this student today. */
  remindedToday: boolean;
}

const ORDER: Record<WorkState, number> = { late: 0, submitted: 0, returned: 1, missing: 2, assigned: 3, graded: 4 };

export function SubmissionsTable({
  assignmentId,
  rows,
  marks,
  dueAt,
  shared,
  canRemind,
  timeZone,
  timeZoneNote,
}: {
  assignmentId: string;
  rows: SubmissionRowView[];
  marks: number;
  dueAt: string | null;
  shared: boolean;
  /** Shared and open: rows that still owe the work get "Remind". */
  canRemind: boolean;
  /** The teacher's time zone: the extension picker works in it. */
  timeZone: string;
  timeZoneNote: string;
}) {
  const [extendFor, setExtendFor] = useState<SubmissionRowView | null>(null);

  const columns: ColumnDef<SubmissionRowView>[] = [
    {
      id: 'student',
      header: 'Student',
      sortValue: (r) => r.name,
      cell: (r) => (
        <Cluster gap="sm" wrap={false}>
          <Avatar name={r.name} size="sm" decorative />
          <Stack gap="xs">
            <span className="font-semibold text-ink">{r.name}</span>
            {r.batches.length > 0 && (
              <Cluster gap="xs">
                {r.batches.map((b) => (
                  <Chip key={b} tone="accent">
                    {b}
                  </Chip>
                ))}
              </Cluster>
            )}
          </Stack>
        </Cluster>
      ),
    },
    {
      id: 'status',
      header: 'Status',
      sortValue: (r) => ORDER[r.state],
      cell: (r) => (
        <Stack gap="xs">
          <WorkStateBadge state={r.state} late={r.late} />
          {r.regrade && <Badge tone="info">Asked for a regrade</Badge>}
          {r.extendedDueLabel && (
            <span className="text-caption text-ink-3">Extended to {r.extendedDueLabel}</span>
          )}
        </Stack>
      ),
    },
    {
      id: 'submitted',
      header: 'Submitted',
      sortValue: (r) => r.submittedAt ?? '',
      cell: (r) => <span className="text-small text-ink-2">{r.submittedAgo ?? '—'}</span>,
    },
    {
      id: 'files',
      header: 'Files',
      cell: (r) =>
        r.files.length ? (
          <Cluster gap="xs">
            {r.files.map((f) => (
              <Chip key={f.id} icon={<FileText aria-hidden />}>
                <a className="no-underline hover:underline" href={`/api/files/${f.id}?disposition=attachment`}>
                  {f.name}
                </a>
              </Chip>
            ))}
          </Cluster>
        ) : r.hasText ? (
          <span className="text-small text-ink-3">Text only</span>
        ) : (
          <span className="text-ink-3">—</span>
        ),
    },
    {
      id: 'marks',
      header: 'Marks',
      align: 'right',
      sortValue: (r) => r.score ?? -1,
      cell: (r) => (r.score !== null ? `${r.score}/${marks}` : '—'),
    },
    {
      id: 'action',
      header: <span className="sr-only">Action</span>,
      mobileLabel: 'Action',
      align: 'right',
      cell: (r) =>
        r.submissionId && (r.state === 'submitted' || r.state === 'late' || r.regrade) ? (
          <Button asChild size="sm" variant="primary">
            <Link href={`/teach/grading/${r.submissionId}`} variant="plain">
              {r.regrade ? 'Regrade' : 'Grade'}
            </Link>
          </Button>
        ) : r.submissionId && (r.state === 'graded' || r.state === 'returned') ? (
          <Button asChild size="sm">
            <Link href={`/teach/grading/${r.submissionId}`} variant="plain">
              Review
            </Link>
          </Button>
        ) : shared ? (
          <Cluster gap="xs" justify="end" wrap={false}>
            {canRemind &&
              (r.state === 'assigned' || r.state === 'missing' || r.state === 'returned') &&
              (r.remindedToday ? (
                <span className="text-caption text-ink-3">Reminded today</span>
              ) : (
                <RemindButton
                  id={assignmentId}
                  owing={1}
                  studentIds={[r.studentId]}
                  label="Remind"
                  variant="ghost"
                  accessibleLabel={`Remind ${r.name}`}
                />
              ))}
            <Button size="sm" variant="ghost" iconLeft={<CalendarClock aria-hidden />} onClick={() => setExtendFor(r)}>
              Extend
            </Button>
          </Cluster>
        ) : null,
    },
  ];

  return (
    <>
      <DataTable
        data={rows}
        columns={columns}
        getRowId={(r) => r.studentId}
        getRowLabel={(r) => r.name}
        caption="Submissions"
        captionHidden
        defaultSort={{ columnId: 'status', direction: 'asc' }}
        rowActions={
          shared
            ? (r) => [
                {
                  label: r.extendedDueAt ? 'Change the extension' : 'Extend the deadline',
                  icon: <CalendarClock />,
                  onSelect: () => setExtendFor(r),
                },
              ]
            : undefined
        }
        emptyState={
          <EmptyState
            icon={<Users aria-hidden />}
            title="Nobody gets this assignment yet"
            description="Edit it and pick the batches or students it’s for."
          />
        }
      />
      <ExtendDeadlineDialog
        key={extendFor?.studentId ?? 'none'}
        open={extendFor !== null}
        onOpenChange={(o) => !o && setExtendFor(null)}
        assignmentId={assignmentId}
        student={extendFor ? { id: extendFor.studentId, name: extendFor.name } : null}
        currentDueAt={dueAt}
        timeZone={timeZone}
        timeZoneNote={timeZoneNote}
        extendedDueAt={extendFor?.extendedDueAt ?? null}
      />
    </>
  );
}
