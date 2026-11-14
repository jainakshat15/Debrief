'use client';

import { Award } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { Badge, DataTable, EmptyState, type ColumnDef, type Tone } from '@/components/ui';

export interface MarksRow {
  id: string;
  title: string;
  /** "Assignment", "Quiz" (+ class). */
  from: string;
  deadline: string | null;
  deadlineSort: number;
  status: { label: string; tone: Tone; hint: string };
  /** "7 / 10", "— / 20" */
  marks: string;
  href: string | null;
}

const columns: ColumnDef<MarksRow>[] = [
  {
    id: 'item',
    header: 'Item',
    cell: (r) => <span className="font-medium text-ink">{r.title}</span>,
    sortValue: (r) => r.title,
  },
  { id: 'from', header: 'From', cell: (r) => r.from, sortValue: (r) => r.from },
  {
    id: 'deadline',
    header: 'Deadline',
    cell: (r) => r.deadline ?? '—',
    sortValue: (r) => r.deadlineSort,
  },
  {
    id: 'status',
    header: 'Status',
    cell: (r) => (
      <Badge tone={r.status.tone} variant={r.status.tone === 'neutral' ? 'outline' : 'soft'} title={r.status.hint}>
        {r.status.label}
      </Badge>
    ),
  },
  { id: 'marks', header: 'Marks', align: 'right', cell: (r) => <span className="font-mono tabular">{r.marks}</span> },
];

/** "My marks" table: every assignment and marked quiz; rows open the item. Becomes cards on phones. */
export function MarksTable({ rows }: { rows: MarksRow[] }) {
  const router = useRouter();
  return (
    <DataTable
      data={rows}
      columns={columns}
      getRowId={(r) => r.id}
      getRowLabel={(r) => r.title}
      caption="Your marks"
      captionHidden
      onRowClick={(r) => {
        if (r.href) router.push(r.href);
      }}
      emptyState={
        <EmptyState
          icon={<Award aria-hidden />}
          title="No marks yet"
          description="When your teacher marks your work or you finish a quiz, your marks show up here."
        />
      }
    />
  );
}
