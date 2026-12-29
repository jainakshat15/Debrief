'use client';

import { ListChecks, Plus } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { useFeature } from '@/lib/features/client';
import {
  Badge,
  Button,
  DataTable,
  DifficultyBadge,
  DifficultyMix,
  EmptyState,
  FilterBar,
  StatusBadge,
  type ColumnDef,
} from '@/components/ui';

export interface QuizListRow {
  itemId: string;
  title: string;
  status: string;
  questionCount: number;
  timeLabel: string;
  overall: 'easy' | 'medium' | 'hard' | null;
  mix: { easy: number; medium: number; hard: number } | null;
  shared: boolean;
  submitted: number;
  needsGrading: number;
  averagePercent: number | null;
  closed: boolean;
  updatedAt: string;
  source: string;
}

type Show = 'all' | 'grading' | 'draft' | 'closed';

/** The teacher's quizzes with search and quick filters (Needs grading, Drafts, Closed). */
export function QuizList({
  rows,
  difficultyOn,
  initialShow,
}: {
  rows: QuizListRow[];
  difficultyOn: boolean;
  initialShow: Show;
}) {
  const aiOn = useFeature('ai_content');
  const router = useRouter();
  const [q, setQ] = useState('');
  const [show, setShow] = useState<Show>(initialShow);
  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return rows.filter(
      (r) =>
        (!needle || r.title.toLowerCase().includes(needle)) &&
        (show === 'all' ||
          (show === 'grading' && r.needsGrading > 0) ||
          (show === 'draft' && r.status === 'draft') ||
          (show === 'closed' && r.closed)),
    );
  }, [rows, q, show]);

  const status = (r: QuizListRow) =>
    r.status === 'draft' ? 'draft' : r.closed ? 'closed' : r.shared ? 'shared' : 'not_shared';

  const columns: ColumnDef<QuizListRow>[] = [
    {
      id: 'title',
      header: 'Quiz',
      cell: (r) => (
        <div className="grid gap-0.5">
          <span className="font-semibold text-ink">{r.title}</span>
          <span className="text-caption text-ink-3">
            {r.questionCount} question{r.questionCount === 1 ? '' : 's'} · {r.timeLabel}
            {r.source === 'ai' ? ' · Made by AI' : ''}
          </span>
        </div>
      ),
      sortValue: (r) => r.title.toLowerCase(),
    },
    ...(difficultyOn
      ? [
          {
            id: 'difficulty',
            header: 'Difficulty',
            hideOnMobile: true,
            cell: (r: QuizListRow) =>
              r.mix && r.questionCount ? (
                <div className="grid w-40 justify-items-start gap-1">
                  {r.overall ? <DifficultyBadge level={r.overall} /> : null}
                  <DifficultyMix easy={r.mix.easy} medium={r.mix.medium} hard={r.mix.hard} hideText />
                </div>
              ) : (
                <span className="text-ink-3">—</span>
              ),
          } satisfies ColumnDef<QuizListRow>,
        ]
      : []),
    {
      id: 'status',
      header: 'Status',
      cell: (r) => (
        <StatusBadge
          status={status(r)}
          map={{
            not_shared: { label: 'Not shared', tone: 'neutral' },
            closed: { label: 'Closed', tone: 'neutral' },
          }}
        />
      ),
    },
    {
      id: 'submitted',
      header: 'Taken by',
      align: 'right',
      cell: (r) => <span className="tabular">{r.submitted}</span>,
      sortValue: (r) => r.submitted,
    },
    {
      id: 'average',
      header: 'Average',
      align: 'right',
      cell: (r) => (
        <span className="tabular">{r.averagePercent === null ? '—' : `${r.averagePercent}%`}</span>
      ),
      sortValue: (r) => r.averagePercent ?? -1,
    },
    {
      id: 'grading',
      header: 'To grade',
      align: 'right',
      cell: (r) =>
        r.needsGrading ? (
          <Badge tone="warning">{r.needsGrading} to grade</Badge>
        ) : (
          <span className="text-ink-3">—</span>
        ),
      sortValue: (r) => r.needsGrading,
    },
  ];

  const counts = {
    grading: rows.filter((r) => r.needsGrading > 0).length,
    draft: rows.filter((r) => r.status === 'draft').length,
    closed: rows.filter((r) => r.closed).length,
  };

  return (
    <div className="grid gap-4">
      <FilterBar
        search={{ value: q, onValueChange: setQ, placeholder: 'Search quizzes', label: 'Search quizzes' }}
        filters={[
          {
            id: 'show',
            label: 'Show',
            multiple: false,
            value: show === 'all' ? [] : [show],
            onChange: (v) => setShow((v[0] as Show | undefined) ?? 'all'),
            options: [
              { value: 'grading', label: 'Needs grading', count: counts.grading },
              { value: 'draft', label: 'Drafts', count: counts.draft },
              { value: 'closed', label: 'Closed', count: counts.closed },
            ],
          },
        ]}
        onClearAll={() => {
          setQ('');
          setShow('all');
        }}
        resultLabel={`${filtered.length} quiz${filtered.length === 1 ? '' : 'zes'}`}
      />
      <DataTable
        data={filtered}
        columns={columns}
        getRowId={(r) => r.itemId}
        getRowLabel={(r) => r.title}
        onRowClick={(r) => router.push(`/teach/quizzes/${r.itemId}`)}
        defaultSort={null}
        caption="Your quizzes"
        captionHidden
        rowActions={(r) => [
          { label: 'Open results', onSelect: () => router.push(`/teach/quizzes/${r.itemId}`) },
          { label: 'Edit quiz', onSelect: () => router.push(`/teach/quizzes/${r.itemId}/edit`) },
          { label: 'Share', onSelect: () => router.push(`/teach/library/${r.itemId}?share=1`) },
        ]}
        emptyState={
          rows.length === 0 ? (
            <EmptyState
              icon={<ListChecks />}
              title="No quizzes yet"
              description={
                aiOn
                  ? 'Build a quiz with auto-marking and a timer, or let the AI draft one from your topics.'
                  : 'Build a quiz with auto-marking and a timer.'
              }
              action={
                <Button asChild variant="primary" iconLeft={<Plus />}>
                  <Link href="/teach/quizzes/new">New quiz</Link>
                </Button>
              }
            />
          ) : (
            <EmptyState size="compact" title="Nothing matches" description="Try another search or filter." />
          )
        }
      />
    </div>
  );
}
