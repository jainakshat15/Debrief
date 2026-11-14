'use client';

import { BookOpen, CheckCircle2, Clock } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Badge, Card, DifficultyBadge, EmptyState, FilterBar, SegmentedControl } from '@/components/ui';
import type { ContentType } from '@/db/schema/content';
import { ContentTypeBadge } from '@/features/content_library/components/content-type-badge';
import { CONTENT_TYPE_META } from '@/features/content_library/lib/content-types';
import { levelOf } from '@/features/difficulty/lib';
import { formatDateTime } from '@/lib/dates';
import NextLink from 'next/link';

export interface ContentListRow {
  id: string;
  type: ContentType;
  title: string;
  teacherName: string;
  /** Null when difficulty is off for this teacher (or unset). */
  difficulty: string | null;
  dueAt: string | null;
  overdue: boolean;
  message: string | null;
  progress: 'opened' | 'done' | null;
  sharedAt: string;
}

type Status = 'all' | 'todo' | 'done';

/** Student content list with status and type filters (cards, one column on phones). */
export function ContentList({ rows, timeZone }: { rows: ContentListRow[]; timeZone: string }) {
  const [status, setStatus] = useState<Status>('todo');
  const [types, setTypes] = useState<string[]>([]);
  const [q, setQ] = useState('');

  const typeOptions = useMemo(() => {
    const present = [...new Set(rows.map((r) => r.type))];
    return present.map((t) => ({
      value: t,
      label: CONTENT_TYPE_META[t].label,
      count: rows.filter((r) => r.type === t).length,
    }));
  }, [rows]);

  const shown = rows.filter(
    (r) =>
      (status === 'all' || (status === 'done' ? r.progress === 'done' : r.progress !== 'done')) &&
      (types.length === 0 || types.includes(r.type)) &&
      (!q.trim() || r.title.toLowerCase().includes(q.trim().toLowerCase())),
  );
  const todo = rows.filter((r) => r.progress !== 'done').length;

  if (rows.length === 0) {
    return (
      <EmptyState
        icon={<BookOpen aria-hidden />}
        title="Nothing shared with you yet"
        description="When your teacher shares notes, flashcards or practice with your batch, they show up here."
      />
    );
  }

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <SegmentedControl<Status>
          aria-label="Show"
          value={status}
          onValueChange={setStatus}
          options={[
            { value: 'todo', label: `To do (${todo})` },
            { value: 'done', label: `Done (${rows.length - todo})` },
            { value: 'all', label: 'All' },
          ]}
        />
      </div>
      <FilterBar
        search={{ value: q, onValueChange: setQ, placeholder: 'Search titles', label: 'Search content' }}
        filters={[{ id: 'type', label: 'Type', options: typeOptions, value: types, onChange: setTypes }]}
        onClearAll={() => setQ('')}
        resultLabel={`${shown.length} item${shown.length === 1 ? '' : 's'}`}
      />
      {shown.length === 0 ? (
        <EmptyState
          size="compact"
          icon={<CheckCircle2 aria-hidden />}
          title={status === 'todo' ? 'All caught up' : 'Nothing matches'}
          description={
            status === 'todo'
              ? 'You have finished everything shared with you. Look at Done to revise.'
              : 'Try another filter.'
          }
        />
      ) : (
        <ul className="grid gap-3 md:grid-cols-2" aria-label="Shared content">
          {shown.map((r) => {
            const level = levelOf(r.difficulty);
            return (
              <li key={r.id}>
                <Card variant="interactive" padding="sm" asChild>
                  <NextLink href={`/learn/content/${r.id}`} className="grid gap-2">
                    <span className="flex flex-wrap items-center gap-2">
                      <ContentTypeBadge type={r.type} />
                      {level ? <DifficultyBadge level={level} /> : null}
                      <span className="grow" />
                      {r.progress === 'done' ? (
                        <Badge tone="success" icon={<CheckCircle2 aria-hidden className="size-3.5" />}>
                          Done
                        </Badge>
                      ) : r.progress === 'opened' ? (
                        <Badge tone="info">Opened</Badge>
                      ) : (
                        <Badge tone="accent">New</Badge>
                      )}
                    </span>
                    <span className="text-h4 text-ink">{r.title}</span>
                    <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-small text-ink-2">
                      <span>From {r.teacherName}</span>
                      {r.dueAt ? (
                        <span
                          className={
                            r.overdue
                              ? 'inline-flex items-center gap-1 text-danger'
                              : 'inline-flex items-center gap-1'
                          }
                        >
                          <Clock aria-hidden className="size-3.5" />
                          {r.overdue ? 'Overdue · ' : 'Due '}
                          {formatDateTime(r.dueAt, { timeZone })}
                        </span>
                      ) : null}
                    </span>
                    {r.message ? (
                      <span className="line-clamp-2 text-small text-ink-3">“{r.message}”</span>
                    ) : null}
                  </NextLink>
                </Card>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
