import 'server-only';
import { Alert, Badge, Grid, Page, PageHeader, Stack } from '@/components/ui';
import { getTeacherContext } from '@/lib/context';
import { formatDate } from '@/lib/dates';
import { getBatchSummary, listRoster } from '../../server/batches';
import { getOrCreateLinkInvite, listPendingBatchInvites } from '../../server/invites';
import { AddStudentsCard } from './add-students-card';
import { BatchActions } from './batch-actions';
import { InviteLinkCard } from './invite-link-card';
import { PendingInvites, RosterTable } from './roster-table';

/** /teach/batches/[batchId]: roster, invite link, email invites, CSV import, pending invites. */
export async function BatchDetailPage({ batchId }: { batchId: string }) {
  const ctx = await getTeacherContext();
  const batch = await getBatchSummary(ctx, batchId);
  const [roster, pending] = await Promise.all([
    listRoster(ctx, batchId),
    listPendingBatchInvites(ctx, batchId),
  ]);
  const link = batch.archived ? null : await getOrCreateLinkInvite(ctx, batchId);
  const tz = ctx.timeZone;
  return (
    <Page>
      <PageHeader
        backHref="/teach/batches"
        backLabel="Batches"
        title={batch.name}
        description={batch.description ?? undefined}
        meta={
          <span className="flex flex-wrap items-center gap-2">
            <Badge tone={batch.kind === 'cohort' ? 'accent' : 'neutral'}>
              {batch.kind === 'cohort' ? 'Whole class' : 'Group'}
            </Badge>
            <span className="text-small text-ink-3">
              {batch.studentCount} student{batch.studentCount === 1 ? '' : 's'}
              {batch.expectedSize ? ` of ${batch.expectedSize} expected` : ''} · {batch.joinedCount} joined
            </span>
          </span>
        }
        actions={
          <BatchActions
            batchId={batch.id}
            archived={batch.archived}
            values={{
              name: batch.name,
              kind: batch.kind,
              expectedSize: batch.expectedSize,
              description: batch.description ?? '',
            }}
          />
        }
      />
      {batch.archived && (
        <Alert tone="warning" title="This batch is archived">
          Students can’t see it and invites don’t work. Restore it to use it again.
        </Alert>
      )}
      <Grid cols="main" gap="lg" align="start">
        <Stack gap="lg">
          <RosterTable
            batchId={batch.id}
            batchName={batch.name}
            rows={roster.map((r) => ({
              studentId: r.studentId,
              name: r.name,
              email: r.email,
              status: r.status,
              addedOn: formatDate(r.enrolledAt, { timeZone: tz }),
            }))}
          />
          <PendingInvites
            rows={pending.map((p) => ({
              inviteId: p.inviteId,
              email: p.email,
              sentOn: p.sentAt ? formatDate(p.sentAt, { timeZone: tz }) : null,
              expired: p.expired,
            }))}
          />
        </Stack>
        {link && (
          <Stack gap="lg" className="max-md:order-first">
            <InviteLinkCard
              batchId={batch.id}
              batchName={batch.name}
              initial={{
                url: link.url,
                code: link.code,
                expiresAt: link.expiresAt.toISOString(),
                useCount: link.useCount,
              }}
            />
            <AddStudentsCard batchId={batch.id} batchName={batch.name} />
          </Stack>
        )}
      </Grid>
    </Page>
  );
}
