'use client';

import { useState } from 'react';
import { RotateCcw, XCircle } from 'lucide-react';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { CodeBlock } from '@/components/ui/code-block';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { DataTable } from '@/components/ui/data-table';
import { EmptyState } from '@/components/ui/empty-state';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { Select } from '@/components/ui/select';
import { StatusBadge } from '@/components/ui/status-badge';
import { cancelJobAction, retryJobAction } from '../actions';
import { UrlPagination, useUrlState } from './url-state';
import { useAdminAction } from './use-admin-action';

function when(iso: string) {
  return new Date(iso).toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Kolkata',
  });
}

export interface JobRowView {
  id: string;
  name: string;
  status: string;
  attempts: number;
  maxAttempts: number;
  lastError: string | null;
  feature: string | null;
  updatedAt: string;
  runAt: string;
}

export function ProblemJobsTable({
  rows,
  page,
  pageCount,
  filter,
}: {
  rows: JobRowView[];
  page: number;
  pageCount: number;
  filter: 'all' | 'failed' | 'dead';
}) {
  const url = useUrlState();
  const [confirm, setConfirm] = useState<{ kind: 'retry' | 'cancel'; job: JobRowView } | null>(null);
  const retry = useAdminAction(retryJobAction, { quietErrors: true, success: 'Job queued to run again' });
  const cancel = useAdminAction(cancelJobAction, { quietErrors: true, success: 'Job cancelled' });
  return (
    <Card>
      <CardHeader
        title="Failed jobs"
        info="“Will retry” jobs run again on their own after a growing delay. “Gave up” (dead) jobs used every attempt — fix the cause, then retry."
        actions={
          <SegmentedControl
            aria-label="Show jobs"
            size="sm"
            value={filter}
            onValueChange={(v) => url.set({ jobs: v === 'all' ? null : v, page: null })}
            options={[
              { value: 'all', label: 'All' },
              { value: 'failed', label: 'Will retry' },
              { value: 'dead', label: 'Gave up' },
            ]}
          />
        }
      />
      <CardBody className="flex flex-col gap-3">
        <DataTable
          data={rows}
          getRowId={(r) => r.id}
          getRowLabel={(r) => `${r.name} (${r.id})`}
          caption="Failed jobs"
          captionHidden
          rowActions={(r) => [
            {
              label: 'Retry now',
              icon: <RotateCcw />,
              onSelect: () => setConfirm({ kind: 'retry', job: r }),
            },
            ...(r.status === 'failed'
              ? [
                  {
                    label: 'Cancel job',
                    icon: <XCircle />,
                    tone: 'danger' as const,
                    onSelect: () => setConfirm({ kind: 'cancel', job: r }),
                  },
                ]
              : []),
          ]}
          columns={[
            {
              id: 'name',
              header: 'Job',
              cell: (r) => (
                <span className="flex flex-col">
                  <span className="font-mono text-small">{r.name}</span>
                  <span className="text-caption text-ink-3">{r.id}</span>
                </span>
              ),
            },
            {
              id: 'status',
              header: 'Status',
              cell: (r) => (
                <StatusBadge
                  status={r.status}
                  map={{
                    failed: { label: 'Will retry', tone: 'warning' },
                    dead: { label: 'Gave up', tone: 'danger' },
                  }}
                />
              ),
            },
            {
              id: 'attempts',
              header: 'Attempts',
              align: 'right',
              cell: (r) => `${r.attempts} of ${r.maxAttempts}`,
            },
            {
              id: 'error',
              header: 'Last error',
              cell: (r) => (
                <span className="line-clamp-2 max-w-md text-small text-ink-2">{r.lastError ?? '—'}</span>
              ),
            },
            {
              id: 'updated',
              header: 'Last tried',
              cell: (r) => <span className="text-small">{when(r.updatedAt)}</span>,
            },
          ]}
          emptyState={
            <EmptyState
              title="No failed jobs"
              description="Background work is running cleanly."
              size="compact"
            />
          }
        />
        <UrlPagination page={page} pageCount={pageCount} label="Job pages" />
      </CardBody>
      <ConfirmDialog
        open={confirm !== null}
        onOpenChange={(o) => !o && setConfirm(null)}
        tone={confirm?.kind === 'cancel' ? 'danger' : 'default'}
        title={
          confirm?.kind === 'cancel' ? `Cancel ${confirm.job.name}?` : `Retry ${confirm?.job.name ?? ''} now?`
        }
        description={
          confirm ? (
            <span className="flex flex-col gap-2">
              <span>
                {confirm.kind === 'cancel'
                  ? 'It won’t run again. Whatever it was doing (for example sending an email) won’t happen.'
                  : 'It goes back in the queue with one more attempt and runs within a minute.'}
              </span>
              {confirm.job.lastError && <CodeBlock code={confirm.job.lastError} wrap copyable={false} />}
            </span>
          ) : undefined
        }
        confirmLabel={confirm?.kind === 'cancel' ? 'Cancel job' : 'Retry job'}
        onConfirm={async () => {
          if (!confirm) return;
          const res =
            confirm.kind === 'cancel'
              ? await cancel.execute({ jobId: confirm.job.id })
              : await retry.execute({ jobId: confirm.job.id });
          if (!res.ok) throw new Error(res.error.message);
          setConfirm(null);
        }}
      />
    </Card>
  );
}

export interface WebhookRowView {
  id: string;
  provider: string;
  eventType: string;
  status: string;
  error: string | null;
  receivedAt: string;
  processedAt: string | null;
}

export function WebhooksTable({ rows, failedOnly }: { rows: WebhookRowView[]; failedOnly: boolean }) {
  const url = useUrlState();
  return (
    <Card id="webhooks">
      <CardHeader
        title="Recent webhooks"
        info="Deliveries from Recall.ai (bot status, recordings, transcripts). Each delivery is stored once; “Failed” means we couldn’t process it."
        actions={
          <SegmentedControl
            aria-label="Show webhooks"
            size="sm"
            value={failedOnly ? 'failed' : 'all'}
            onValueChange={(v) => url.set({ hooks: v === 'failed' ? 'failed' : null })}
            options={[
              { value: 'all', label: 'All' },
              { value: 'failed', label: 'Failed' },
            ]}
          />
        }
      />
      <CardBody>
        <DataTable
          data={rows}
          getRowId={(r) => r.id}
          getRowLabel={(r) => `${r.eventType} ${r.id}`}
          caption="Recent webhooks"
          captionHidden
          columns={[
            {
              id: 'event',
              header: 'Event',
              cell: (r) => (
                <span className="flex flex-col">
                  <span className="font-mono text-small">{r.eventType}</span>
                  <span className="text-caption text-ink-3">{r.provider}</span>
                </span>
              ),
            },
            {
              id: 'status',
              header: 'Outcome',
              cell: (r) => (
                <StatusBadge
                  status={r.status}
                  map={{
                    received: { label: 'Received', tone: 'info' },
                    processed: { label: 'Processed', tone: 'success' },
                    ignored: { label: 'Ignored', tone: 'neutral' },
                  }}
                />
              ),
            },
            {
              id: 'error',
              header: 'Error',
              cell: (r) => (
                <span className="line-clamp-2 max-w-md text-small text-ink-2">{r.error ?? '—'}</span>
              ),
            },
            {
              id: 'received',
              header: 'Received',
              cell: (r) => <span className="text-small">{when(r.receivedAt)}</span>,
            },
          ]}
          emptyState={
            <EmptyState
              title={failedOnly ? 'No failed webhooks' : 'No webhooks yet'}
              description="They appear when the recording bot reports on a class."
              size="compact"
            />
          }
        />
      </CardBody>
    </Card>
  );
}

export interface AuditRowView {
  id: string;
  action: string;
  targetType: string;
  targetId: string | null;
  diff: Record<string, unknown> | null;
  actorName: string | null;
  orgName: string | null;
  createdAt: string;
}

function describeDiff(diff: Record<string, unknown> | null): string {
  if (!diff) return '';
  return Object.entries(diff)
    .map(([k, v]) => {
      if (v && typeof v === 'object' && 'from' in v && 'to' in v) {
        const fv = (v as { from: unknown }).from;
        const tv = (v as { to: unknown }).to;
        return `${k}: ${JSON.stringify(fv)} → ${JSON.stringify(tv)}`;
      }
      return `${k}: ${JSON.stringify(v)}`;
    })
    .join('; ');
}

export function AuditTable({
  rows,
  page,
  pageCount,
  areas,
  actors,
  targetTypes,
}: {
  rows: AuditRowView[];
  page: number;
  pageCount: number;
  areas: string[];
  actors: { id: string; name: string }[];
  targetTypes: string[];
}) {
  const url = useUrlState();
  return (
    <Card>
      <CardHeader
        title="Changes"
        info="Every change made in the admin and institute consoles, newest first. Times are India time."
      />
      <CardBody className="flex flex-col gap-3">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Field label="Area">
            <Select
              value={url.get('area') || 'all'}
              onValueChange={(v) => url.set({ area: v === 'all' ? null : v })}
              options={[{ value: 'all', label: 'All areas' }, ...areas.map((a) => ({ value: a, label: a }))]}
            />
          </Field>
          <Field label="Changed by">
            <Select
              value={url.get('actor') || 'all'}
              onValueChange={(v) => url.set({ actor: v === 'all' ? null : v })}
              options={[
                { value: 'all', label: 'Anyone' },
                ...actors.map((a) => ({ value: a.id, label: a.name })),
              ]}
            />
          </Field>
          <Field label="Target">
            <Select
              value={url.get('target') || 'all'}
              onValueChange={(v) => url.set({ target: v === 'all' ? null : v })}
              options={[
                { value: 'all', label: 'Anything' },
                ...targetTypes.map((t) => ({ value: t, label: t })),
              ]}
            />
          </Field>
          <Field label="Since">
            <Input
              type="date"
              defaultValue={url.get('since')}
              onChange={(e) => url.set({ since: e.target.value || null })}
            />
          </Field>
        </div>
        <DataTable
          data={rows}
          getRowId={(r) => r.id}
          getRowLabel={(r) => `${r.action} ${r.id}`}
          caption="Audit log"
          captionHidden
          columns={[
            {
              id: 'when',
              header: 'When',
              cell: (r) => <span className="whitespace-nowrap text-small">{when(r.createdAt)}</span>,
            },
            { id: 'who', header: 'Who', cell: (r) => r.actorName ?? 'System' },
            {
              id: 'action',
              header: 'Action',
              cell: (r) => <span className="font-mono text-small">{r.action}</span>,
            },
            {
              id: 'target',
              header: 'Target',
              cell: (r) => (
                <span className="flex flex-col text-small">
                  <span>
                    {r.targetType}
                    {r.targetId ? ` · ${r.targetId}` : ''}
                  </span>
                  {r.orgName && <span className="text-caption text-ink-3">{r.orgName}</span>}
                </span>
              ),
            },
            {
              id: 'diff',
              header: 'Change',
              cell: (r) => (
                <span className="line-clamp-3 max-w-md break-all font-mono text-caption text-ink-2">
                  {describeDiff(r.diff) || '—'}
                </span>
              ),
            },
          ]}
          emptyState={
            <EmptyState
              title="No changes match"
              description="Clear the filters to see everything."
              size="compact"
            />
          }
        />
        <UrlPagination page={page} pageCount={pageCount} label="Audit pages" />
      </CardBody>
    </Card>
  );
}
