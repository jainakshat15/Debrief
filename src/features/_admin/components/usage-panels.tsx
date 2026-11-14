'use client';

import { useRouter } from 'next/navigation';
import { Download } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Cluster } from '@/components/ui/cluster';
import { DataTable, type SortState } from '@/components/ui/data-table';
import { EmptyState } from '@/components/ui/empty-state';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Link } from '@/components/ui/link';
import { SearchInput } from '@/components/ui/search-input';
import { Select } from '@/components/ui/select';
import { formatINR } from '@/lib/money';
import { formatCount, formatMinutes, formatUsd } from '../format';
import { RANGE_LABELS } from '../range';
import { RANGE_PRESETS, type UsageFilter } from '../schemas';
import type { StudentActivityRow, TeacherUsageRow } from '../server/usage';
import { UrlPagination, useUrlState } from './url-state';

function relative(iso: string | null) {
  if (!iso) return 'No activity';
  const diff = Date.now() - new Date(iso).getTime();
  const d = Math.floor(diff / 86_400_000);
  if (d <= 0) {
    const h = Math.floor(diff / 3_600_000);
    return h <= 0 ? 'Just now' : `${h} h ago`;
  }
  return d === 1 ? 'Yesterday' : `${d} d ago`;
}

export function UsageFilters({
  institutes,
  fromKey,
  toKey,
  exportHref,
  showSearch = true,
  showInstitute = true,
}: {
  institutes: { id: string; name: string }[];
  fromKey: string;
  toKey: string;
  exportHref: string;
  showSearch?: boolean;
  showInstitute?: boolean;
}) {
  const url = useUrlState();
  const range = url.get('range') || '30d';
  return (
    <div
      className="flex flex-col gap-3 rounded-md border border-line bg-surface p-3 md:flex-row md:flex-wrap md:items-end"
      aria-busy={url.isPending}
    >
      <Field label="Date range" className="md:w-44">
        <Select
          value={range}
          onValueChange={(v) =>
            url.set({
              range: v === '30d' ? null : v,
              from: v === 'custom' ? fromKey : null,
              to: v === 'custom' ? toKey : null,
            })
          }
          options={RANGE_PRESETS.map((p) => ({ value: p, label: RANGE_LABELS[p] }))}
        />
      </Field>
      {range === 'custom' && (
        <div className="grid grid-cols-2 gap-3 md:flex">
          <Field label="From">
            <Input
              type="date"
              defaultValue={fromKey}
              max={toKey}
              onChange={(e) => e.target.value && url.set({ from: e.target.value })}
            />
          </Field>
          <Field label="To">
            <Input
              type="date"
              defaultValue={toKey}
              min={fromKey}
              onChange={(e) => e.target.value && url.set({ to: e.target.value })}
            />
          </Field>
        </div>
      )}
      {showInstitute && (
        <Field
          label="Institute"
          className="md:w-56"
          info="Only activity inside this institute's workspace, and only its teachers."
        >
          <Select
            value={url.get('org') || 'all'}
            onValueChange={(v) => url.set({ org: v === 'all' ? null : v })}
            options={[
              { value: 'all', label: 'All workspaces' },
              ...institutes.map((i) => ({ value: i.id, label: i.name })),
            ]}
          />
        </Field>
      )}
      {showSearch && (
        <Field label="Teacher" className="md:w-64">
          <SearchInput
            placeholder="Name or email"
            defaultValue={url.get('q')}
            debounceMs={300}
            onValueChange={(v) => url.set({ q: v || null })}
          />
        </Field>
      )}
      <div className="md:ml-auto">
        <Button asChild variant="secondary" iconLeft={<Download />}>
          <a href={exportHref} download>
            Export CSV
          </a>
        </Button>
      </div>
    </div>
  );
}

type Row = Omit<TeacherUsageRow, 'lastActiveAt'> & { lastActiveAt: string | null };

const SORT_COLUMNS: Record<string, UsageFilter['sort']> = {
  name: 'name',
  students: 'students',
  activeStudents: 'activeStudents',
  classes: 'classes',
  minutes: 'minutes',
  aiCost: 'aiCost',
  price: 'price',
};

export function TeacherUsageTable({
  rows,
  page,
  pageCount,
  sort,
  dir,
  drillQuery,
}: {
  rows: Row[];
  page: number;
  pageCount: number;
  sort: UsageFilter['sort'];
  dir: UsageFilter['dir'];
  drillQuery: string;
}) {
  const router = useRouter();
  const url = useUrlState();
  const sortState: SortState = { columnId: sort, direction: dir };
  return (
    <div className="flex flex-col gap-3">
      <DataTable
        data={rows}
        getRowId={(r) => r.userId}
        getRowLabel={(r) => r.name}
        caption="Usage by teacher"
        captionHidden
        manualSorting
        sort={sortState}
        onSortChange={(s) =>
          url.set({
            sort: s ? (SORT_COLUMNS[s.columnId] ?? null) : null,
            dir: s?.direction === 'asc' ? 'asc' : null,
          })
        }
        onRowClick={(r) => router.push(`/admin/usage/${r.userId}${drillQuery}`)}
        stickyFirstColumn
        columns={[
          {
            id: 'name',
            header: 'Teacher',
            sortable: true,
            cell: (r) => (
              <span className="flex min-w-40 flex-col">
                <Link
                  href={`/admin/usage/${r.userId}${drillQuery}`}
                  variant="plain"
                  className="font-semibold text-accent-ink hover:underline"
                >
                  {r.name}
                </Link>
                <span className="text-caption text-ink-3">{r.email}</span>
              </span>
            ),
          },
          {
            id: 'students',
            header: 'Students',
            align: 'right',
            sortable: true,
            cell: (r) => formatCount(r.students),
          },
          {
            id: 'activeStudents',
            header: 'Active students',
            align: 'right',
            sortable: true,
            cell: (r) => formatCount(r.activeStudents),
          },
          {
            id: 'classes',
            header: 'Classes',
            align: 'right',
            sortable: true,
            cell: (r) => (
              <span>
                {formatCount(r.classes)}
                <span className="block text-caption text-ink-3">
                  {formatCount(r.classesRecorded)} recorded
                </span>
              </span>
            ),
          },
          {
            id: 'minutes',
            header: 'Recorded',
            align: 'right',
            sortable: true,
            cell: (r) => formatMinutes(r.recordingMinutes),
          },
          {
            id: 'aiCost',
            header: 'AI cost',
            align: 'right',
            sortable: true,
            cell: (r) => (
              <span>
                {formatUsd(r.aiCostMicroUsd)}
                <span className="block text-caption text-ink-3">{formatCount(r.aiTokens)} tokens</span>
              </span>
            ),
          },
          {
            id: 'price',
            header: 'Monthly price',
            align: 'right',
            sortable: true,
            cell: (r) => (
              <span>
                {formatINR(r.monthlyPricePaise)}
                <span className="block text-caption text-ink-3">
                  {formatCount(r.featuresSelected)} features
                </span>
              </span>
            ),
          },
          {
            id: 'last',
            header: 'Last active',
            hideOnMobile: true,
            cell: (r) => <span className="text-ink-2">{relative(r.lastActiveAt)}</span>,
          },
        ]}
        emptyState={
          <EmptyState
            title="No teachers match"
            description="Change the date range, institute or search to see more teachers."
            size="compact"
          />
        }
      />
      <UrlPagination page={page} pageCount={pageCount} label="Teacher pages" />
    </div>
  );
}

type StudentRow = Omit<StudentActivityRow, 'lastActiveAt'> & { lastActiveAt: string | null };

export function StudentActivityTable({
  rows,
  page,
  pageCount,
}: {
  rows: StudentRow[];
  page: number;
  pageCount: number;
}) {
  const router = useRouter();
  return (
    <div className="flex flex-col gap-3">
      <DataTable
        data={rows}
        getRowId={(r) => r.studentId}
        getRowLabel={(r) => r.name}
        caption="Students and their activity"
        captionHidden
        stickyFirstColumn
        onRowClick={(r) => r.userId && router.push(`/admin/users/${r.userId}`)}
        columns={[
          {
            id: 'name',
            header: 'Student',
            sortValue: (r) => r.name,
            cell: (r) => (
              <span className="flex min-w-36 flex-col">
                <span className="font-semibold">{r.name}</span>
                <span className="text-caption text-ink-3">{r.email}</span>
                {!r.userId && (
                  <span>
                    <Badge tone="neutral" size="sm">
                      No account yet
                    </Badge>
                  </span>
                )}
              </span>
            ),
          },
          {
            id: 'batches',
            header: 'Batches',
            cell: (r) => <span className="text-small text-ink-2">{r.batches.join(', ') || '—'}</span>,
          },
          {
            id: 'signIns',
            header: 'Sign-ins',
            align: 'right',
            sortValue: (r) => r.signIns,
            cell: (r) => formatCount(r.signIns),
          },
          {
            id: 'attended',
            header: 'Classes attended',
            align: 'right',
            sortValue: (r) => r.classesAttended,
            cell: (r) => (
              <span>
                {formatCount(r.classesAttended)}
                {r.minutesInClass > 0 && (
                  <span className="block text-caption text-ink-3">{formatMinutes(r.minutesInClass)}</span>
                )}
              </span>
            ),
          },
          {
            id: 'quizzes',
            header: 'Quizzes',
            align: 'right',
            sortValue: (r) => r.quizzes,
            cell: (r) => formatCount(r.quizzes),
          },
          {
            id: 'submissions',
            header: 'Submissions',
            align: 'right',
            sortValue: (r) => r.submissions,
            cell: (r) => formatCount(r.submissions),
          },
          {
            id: 'questions',
            header: 'Questions',
            align: 'right',
            sortValue: (r) => r.questions,
            cell: (r) => formatCount(r.questions),
          },
          {
            id: 'last',
            header: 'Last active',
            sortValue: (r) => r.lastActiveAt ?? '',
            cell: (r) => <span className="text-ink-2">{relative(r.lastActiveAt)}</span>,
          },
        ]}
        emptyState={
          <EmptyState
            title="No students yet"
            description="This teacher hasn’t added students to a batch yet."
            size="compact"
          />
        }
      />
      <UrlPagination page={page} pageCount={pageCount} label="Student pages" />
    </div>
  );
}

export function FeatureChips({ names }: { names: string[] }) {
  if (!names.length) return <span className="text-small text-ink-3">No features selected</span>;
  return (
    <Cluster gap="xs">
      {names.map((n) => (
        <Badge key={n} tone="neutral">
          {n}
        </Badge>
      ))}
    </Cluster>
  );
}
