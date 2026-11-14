'use client';

import { BookOpen, CalendarDays } from 'lucide-react';
import { Badge, DataTable, EmptyState, Link, type ColumnDef, type Tone } from '@/components/ui';

export type WorkStatus = 'marked' | 'to_mark' | 'overdue' | 'opened' | 'not_started' | 'done';

export interface WorkRowView {
  id: string;
  title: string;
  kindLabel: string;
  classTitle: string | null;
  due: string | null;
  status: WorkStatus;
  score: number | null;
  marks: number;
  href: string;
}

const WORK_STATUS: Record<WorkStatus, { label: string; tone: Tone }> = {
  marked: { label: 'Marked', tone: 'success' },
  done: { label: 'Done', tone: 'success' },
  to_mark: { label: 'To mark', tone: 'warning' },
  overdue: { label: 'Overdue', tone: 'danger' },
  opened: { label: 'Opened', tone: 'info' },
  not_started: { label: 'Not started', tone: 'neutral' },
};

export function WorkTable({ rows, firstName }: { rows: WorkRowView[]; firstName: string }) {
  const columns: ColumnDef<WorkRowView>[] = [
    {
      id: 'item',
      header: 'Item',
      cell: (r) => (
        <span className="grid min-w-0">
          <Link href={r.href} className="font-semibold">
            {r.title}
          </Link>
          <span className="text-caption text-ink-3">{r.kindLabel}</span>
        </span>
      ),
    },
    { id: 'class', header: 'Class', cell: (r) => r.classTitle ?? <span className="text-ink-3">No class</span> },
    { id: 'due', header: 'Deadline', cell: (r) => r.due ?? <span className="text-ink-3">—</span> },
    {
      id: 'status',
      header: 'Status',
      cell: (r) => <Badge tone={WORK_STATUS[r.status].tone}>{WORK_STATUS[r.status].label}</Badge>,
    },
    {
      id: 'marks',
      header: 'Marks',
      align: 'right',
      cell: (r) => (
        <span className="tabular">
          {r.score === null ? '—' : r.score} / {r.marks}
        </span>
      ),
    },
  ];
  return (
    <DataTable
      data={rows}
      columns={columns}
      getRowId={(r) => r.id}
      getRowLabel={(r) => r.title}
      caption="Work and marks"
      captionHidden
      emptyState={<EmptyState icon={<BookOpen />} size="compact" title={`Nothing shared with ${firstName} yet.`} />}
    />
  );
}

export type AttendanceStatus = 'present' | 'late' | 'absent' | 'excused' | 'upcoming' | 'in_progress' | null;

export interface ClassRowView {
  id: string;
  title: string;
  when: string;
  attendance: AttendanceStatus;
  minutes: number | null;
}

const ATTENDANCE: Record<Exclude<AttendanceStatus, null>, { label: string; tone: Tone }> = {
  present: { label: 'Present', tone: 'success' },
  late: { label: 'Late', tone: 'warning' },
  absent: { label: 'Absent', tone: 'danger' },
  excused: { label: 'Excused', tone: 'neutral' },
  upcoming: { label: 'Upcoming', tone: 'info' },
  in_progress: { label: 'In progress', tone: 'warning' },
};

export function ClassesTable({
  rows,
  firstName,
  attendanceOn,
}: {
  rows: ClassRowView[];
  firstName: string;
  attendanceOn: boolean;
}) {
  const columns: ColumnDef<ClassRowView>[] = [
    {
      id: 'class',
      header: 'Class',
      cell: (r) => (
        <Link href={`/teach/classes/${r.id}`} className="font-semibold">
          {r.title}
        </Link>
      ),
    },
    { id: 'when', header: 'When', cell: (r) => r.when },
    ...(attendanceOn
      ? [
          {
            id: 'attendance',
            header: 'Attendance',
            cell: (r: ClassRowView) =>
              r.attendance ? (
                <Badge tone={ATTENDANCE[r.attendance].tone}>{ATTENDANCE[r.attendance].label}</Badge>
              ) : (
                <span className="text-ink-3">—</span>
              ),
          } satisfies ColumnDef<ClassRowView>,
          {
            id: 'minutes',
            header: 'Minutes',
            align: 'right',
            cell: (r: ClassRowView) =>
              r.minutes === null ? <span className="text-ink-3">—</span> : <span className="tabular">{r.minutes}</span>,
          } satisfies ColumnDef<ClassRowView>,
        ]
      : []),
  ];
  return (
    <DataTable
      data={rows}
      columns={columns}
      getRowId={(r) => r.id}
      getRowLabel={(r) => r.title}
      caption="Classes"
      captionHidden
      emptyState={
        <EmptyState icon={<CalendarDays />} size="compact" title={`${firstName} has not been in a class yet.`} />
      }
    />
  );
}
