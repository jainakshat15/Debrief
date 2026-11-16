'use client';

import { useRouter } from 'next/navigation';
import { useMemo, useState, type ReactNode } from 'react';
import { ArrowRight, Users } from 'lucide-react';
import type { FlagReason } from '@/db/schema/insights';
import {
  Avatar,
  Badge,
  Button,
  Card,
  Chip,
  cn,
  DataTable,
  EmptyState,
  FilterBar,
  InfoTip,
  Link,
  Section,
  Stack,
  type ColumnDef,
} from '@/components/ui';
import {
  BulkBatchActions,
  EditBatchButton,
  InviteStudentButton,
  NewBatchButton,
  RowBatches,
  type RosterBatch,
} from '@/features/_platform/client';
import { NOT_IN_BATCH } from './list-filter';
import { reasonsText, RiskBadge } from './risk-badge';

export interface StudentListRow {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  batches: { id: string; name: string }[];
  attendance: { attended: number; total: number } | null;
  work: { done: number; assigned: number; overdue: number };
  marksPct: number | null;
  portal: boolean;
  /** ISO time of the last portal invite email, or null. */
  invitedAt: string | null;
  flag: { status: 'open' | 'dismissed' | 'resolved'; riskScore: number; reasons: FlagReason[] } | null;
}

export interface StudentListBatch {
  id: string;
  name: string;
  kind: 'cohort' | 'group';
  count: number;
}


export interface StudentListState {
  q: string;
  /** A batch id, `NOT_IN_BATCH`, or null for everyone. */
  batch: string | null;
  sort: 'name' | 'risk';
  risk: boolean;
}

const ATTENDANCE_TIP = 'Classes the student came to, on time or late, out of the classes held so far.';
const WORK_TIP =
  'Work finished or handed in, out of everything given to them. Overdue means a deadline passed without it.';
const MARKS_TIP = 'Marks earned on all graded work, quizzes included, out of the marks possible so far.';
const PORTAL_TIP =
  'Where students see their classes, summaries and work. Has access means they can sign in; Not invited means they can’t sign in yet.';

function HeaderWithTip({ label, tip }: { label: string; tip: string }) {
  return (
    <span className="inline-flex items-center gap-1">
      {label}
      <InfoTip label={`About ${label}`}>{tip}</InfoTip>
    </span>
  );
}

function riskOf(r: StudentListRow): number {
  return r.flag && r.flag.status === 'open' ? r.flag.riskScore : r.flag?.status === 'dismissed' ? 0.5 : 0;
}

export function StudentsList({
  rows,
  batches,
  attendanceOn,
  initial,
  manageBatches = [],
}: {
  rows: StudentListRow[];
  batches: StudentListBatch[];
  attendanceOn: boolean;
  initial: StudentListState;
  /** Batches the teacher can manage (edit, add to, remove from). */
  manageBatches?: RosterBatch[];
}) {
  const router = useRouter();
  const [state, setState] = useState<StudentListState>(initial);

  function update(next: Partial<StudentListState>) {
    const merged = { ...state, ...next };
    setState(merged);
    const params = new URLSearchParams();
    if (merged.q) params.set('q', merged.q);
    if (merged.batch) params.set('batch', merged.batch);
    if (merged.sort !== 'name') params.set('sort', merged.sort);
    if (merged.risk) params.set('risk', '1');
    const qs = params.toString();
    router.replace(qs ? `?${qs}` : '?', { scroll: false });
  }

  const visible = useMemo(() => {
    const q = state.q.trim().toLowerCase();
    const out = rows.filter((r) => {
      if (state.batch === NOT_IN_BATCH) {
        if (r.batches.length) return false;
      } else if (state.batch && !r.batches.some((b) => b.id === state.batch)) return false;
      if (state.risk && r.flag?.status !== 'open') return false;
      if (!q) return true;
      return [r.name, r.email, r.phone ?? '', ...r.batches.map((b) => b.name)].some((v) => v.toLowerCase().includes(q));
    });
    return state.sort === 'risk'
      ? out.sort((a, b) => riskOf(b) - riskOf(a) || a.name.localeCompare(b.name))
      : out.sort((a, b) => a.name.localeCompare(b.name));
  }, [rows, state]);

  const behind = rows.filter((r) => r.flag?.status === 'open').length;
  // Every batch the teacher manages gets a card, empty ones too (so a new batch shows up straight away).
  const cards: StudentListBatch[] = [
    ...batches,
    ...manageBatches
      .filter((m) => !batches.some((b) => b.id === m.id))
      .map((m) => ({ id: m.id, name: m.name, kind: m.kind, count: 0 })),
  ].sort((a, b) => (a.kind === 'cohort' ? 0 : 1) - (b.kind === 'cohort' ? 0 : 1) || a.name.localeCompare(b.name));
  const selectedBatch = batches.find((b) => b.id === state.batch);
  const notInBatch = rows.filter((r) => r.batches.length === 0).length;
  const showingNotInBatch = state.batch === NOT_IN_BATCH;
  const sectionTitle = showingNotInBatch ? 'Not in a batch' : (selectedBatch?.name ?? 'All students');

  const columns: ColumnDef<StudentListRow>[] = [
    {
      id: 'student',
      header: 'Student',
      cell: (r) => (
        <span className="flex min-w-0 items-center gap-2.5 sm:min-w-40">
          <Avatar name={r.name} size="sm" decorative />
          <span className="grid min-w-0">
            <Link href={`/teach/students/${r.id}`} className="truncate font-semibold">
              {r.name}
            </Link>
            <span className="truncate text-caption text-ink-3">{r.email}</span>
          </span>
        </span>
      ),
    },
    {
      id: 'batches',
      header: 'Batches',
      cell: (r) =>
        manageBatches.length ? (
          <RowBatches student={{ id: r.id, name: r.name }} batches={r.batches} allBatches={manageBatches} />
        ) : r.batches.length ? (
          <span className="flex flex-wrap gap-1">
            {r.batches.map((b) => (
              <Chip key={b.id} tone="accent">
                {b.name}
              </Chip>
            ))}
          </span>
        ) : (
          <span className="text-ink-3">Not in a batch</span>
        ),
    },
    ...(attendanceOn
      ? [
          {
            id: 'attendance',
            header: <HeaderWithTip label="Attendance" tip={ATTENDANCE_TIP} />,
            mobileLabel: 'Attendance',
            hideOnMobile: true,
            cell: (r: StudentListRow) =>
              r.attendance && r.attendance.total > 0 ? (
                <span className="tabular">
                  <b>{r.attendance.attended}</b> / {r.attendance.total}
                </span>
              ) : (
                <span className="text-ink-3">—</span>
              ),
          } satisfies ColumnDef<StudentListRow>,
        ]
      : []),
    {
      id: 'work',
      header: <HeaderWithTip label="Work done" tip={WORK_TIP} />,
      mobileLabel: 'Work done',
      cell: (r) =>
        r.work.assigned ? (
          <span className="flex flex-wrap items-center gap-1.5">
            <span className="tabular">
              <b>{r.work.done}</b> / {r.work.assigned}
            </span>
            {r.work.overdue > 0 && <Badge tone="danger">{r.work.overdue} overdue</Badge>}
          </span>
        ) : (
          <span className="text-ink-3">—</span>
        ),
    },
    {
      id: 'marks',
      header: <HeaderWithTip label="Marks" tip={MARKS_TIP} />,
      mobileLabel: 'Marks',
      align: 'right',
      cell: (r) =>
        r.marksPct === null ? <span className="text-ink-3">—</span> : <span className="tabular">{r.marksPct}%</span>,
    },
    {
      id: 'status',
      header: 'Status',
      cell: (r) =>
        r.flag ? (
          <span className="flex items-center gap-1">
            <RiskBadge score={r.flag.riskScore} dismissed={r.flag.status === 'dismissed'} />
            <InfoTip label={`Why ${r.name} is flagged`}>{reasonsText(r.flag.reasons)}</InfoTip>
          </span>
        ) : (
          <span className="text-small text-ink-3">On track</span>
        ),
    },
    {
      id: 'portal',
      header: <HeaderWithTip label="Student portal" tip={PORTAL_TIP} />,
      mobileLabel: 'Student portal',
      hideOnMobile: true,
      cell: (r) =>
        r.portal ? (
          <Badge tone="success">Has access</Badge>
        ) : (
          <span className="flex flex-wrap items-center gap-1">
            <Badge tone="neutral" variant="outline">
              {r.invitedAt ? 'Invited' : 'Not invited'}
            </Badge>
            {r.batches.some((b) => manageBatches.some((m) => m.id === b.id)) && (
              <InviteStudentButton student={{ id: r.id, name: r.name }} invitedAt={r.invitedAt} />
            )}
          </span>
        ),
    },
  ];

  const filtering = Boolean(state.q || state.risk);

  return (
    <Stack gap="lg">
      <Section
        title="Batches"
        actions={
          <span className="flex flex-wrap items-center gap-2">
            <Button asChild size="sm" variant="ghost" iconRight={<ArrowRight aria-hidden />}>
              <Link href="/teach/batches" variant="plain">
                Invite links
              </Link>
            </Button>
            <NewBatchButton />
          </span>
        }
      >
        <div className="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(210px,1fr))]">
          <BatchCard
            selected={state.batch === null}
            title="All students"
            meta={`${rows.length} student${rows.length === 1 ? '' : 's'} · ${cards.length} batch${cards.length === 1 ? '' : 'es'}`}
            onSelect={() => update({ batch: null })}
          />
          {cards.map((b) => {
            const editable = manageBatches.find((m) => m.id === b.id);
            return (
              <BatchCard
                key={b.id}
                selected={state.batch === b.id}
                title={b.name}
                meta={`${b.kind === 'cohort' ? 'Whole class' : 'Small group'} · ${b.count} student${b.count === 1 ? '' : 's'}`}
                onSelect={() => update({ batch: b.id })}
                edit={editable ? <EditBatchButton batch={editable} /> : undefined}
              />
            );
          })}
          {notInBatch > 0 && (
            <BatchCard
              selected={showingNotInBatch}
              title="Not in a batch"
              meta={`${notInBatch} student${notInBatch === 1 ? '' : 's'} · add them to a batch`}
              onSelect={() => update({ batch: NOT_IN_BATCH })}
            />
          )}
        </div>
      </Section>

      <Section
        title={sectionTitle}
        actions={
          showingNotInBatch ? (
            <Button asChild size="sm" iconRight={<ArrowRight aria-hidden />}>
              <Link href="/teach/batches" variant="plain">
                Add to a batch
              </Link>
            </Button>
          ) : undefined
        }
      >
        <Stack gap="md">
          {showingNotInBatch && (
            <p className="text-small text-ink-2">
              These students are on your roster but in no batch, so batch-wide classes, work and content don’t reach
              them. Add them to a batch on the Batches page.
            </p>
          )}
          <FilterBar
            search={{
              value: state.q,
              onValueChange: (q) => update({ q }),
              placeholder: 'Search name, email, phone or batch',
              label: 'Search students',
              debounceMs: 150,
            }}
            filters={[
              {
                id: 'risk',
                label: 'Status',
                multiple: false,
                options: [{ value: 'behind', label: 'Falling behind only', count: behind }],
                value: state.risk ? ['behind'] : [],
                onChange: (v) => update({ risk: v.includes('behind') }),
              },
            ]}
            sort={{
              value: state.sort,
              options: [
                { value: 'name', label: 'Name (A–Z)' },
                { value: 'risk', label: 'Risk (highest first)' },
              ],
              onChange: (v) => update({ sort: v === 'risk' ? 'risk' : 'name' }),
            }}
            onClearAll={() => update({ q: '', risk: false })}
            resultLabel={`${visible.length} student${visible.length === 1 ? '' : 's'}`}
          />
          <DataTable
            data={visible}
            columns={columns}
            getRowId={(r) => r.id}
            getRowLabel={(r) => r.name}
            caption="Your students"
            captionHidden
            onRowClick={(r) => router.push(`/teach/students/${r.id}`)}
            selectable={manageBatches.length > 0}
            bulkActions={(sel) => <BulkBatchActions selected={sel} allBatches={manageBatches} />}
            emptyState={
              <EmptyState
                icon={<Users />}
                size="compact"
                title="No students match."
                action={
                  filtering ? (
                    <Button size="sm" onClick={() => update({ q: '', risk: false })}>
                      Clear search
                    </Button>
                  ) : undefined
                }
              />
            }
          />
        </Stack>
      </Section>
    </Stack>
  );
}

function BatchCard({
  title,
  meta,
  selected,
  onSelect,
  edit,
}: {
  title: string;
  meta: string;
  selected: boolean;
  onSelect: () => void;
  edit?: ReactNode;
}) {
  return (
    <Card variant="interactive" padding="sm" className={cn('relative', selected && 'border-accent bg-accent-soft')}>
      <button
        type="button"
        aria-pressed={selected}
        onClick={onSelect}
        className={cn('grid w-full gap-1 text-left after:absolute after:inset-0', edit && 'pe-8')}
      >
        <span className="truncate font-semibold text-ink">{title}</span>
        <span className="text-small text-ink-2">{meta}</span>
      </button>
      {edit && <span className="absolute end-1.5 top-1.5 z-1">{edit}</span>}
    </Card>
  );
}
