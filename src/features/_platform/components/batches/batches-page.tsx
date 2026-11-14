import 'server-only';
import NextLink from 'next/link';
import { Archive, Plus, Users } from 'lucide-react';
import { Badge, Button, Card, EmptyState, Link, Page, PageHeader, ProgressBar } from '@/components/ui';
import { getTeacherContext } from '@/lib/context';
import { listBatches, type BatchSummary } from '../../server/batches';
import { BatchFormDialog } from './batch-form-dialog';

function BatchCard({ b }: { b: BatchSummary }) {
  const lead = b.teachers.find((t) => t.role === 'lead');
  return (
    <Card variant="interactive" asChild padding="md">
      <NextLink href={`/teach/batches/${b.id}`} className="grid gap-3" data-testid="batch-card">
        <div className="flex items-start justify-between gap-2">
          <div className="grid min-w-0 gap-0.5">
            <h2 className="truncate text-h3">{b.name}</h2>
            <p className="text-small text-ink-2">
              {b.studentCount} student{b.studentCount === 1 ? '' : 's'}
              {b.expectedSize ? ` of ${b.expectedSize} expected` : ''}
            </p>
          </div>
          <Badge tone={b.kind === 'cohort' ? 'accent' : 'neutral'}>
            {b.kind === 'cohort' ? 'Whole class' : 'Group'}
          </Badge>
        </div>
        {b.description && <p className="line-clamp-2 text-small text-ink-2">{b.description}</p>}
        <ProgressBar
          size="sm"
          label="Joined the student portal"
          value={b.joinedCount}
          max={Math.max(b.studentCount, 1)}
          valueText={`${b.joinedCount} of ${b.studentCount} joined`}
          showValue
        />
        <div className="flex flex-wrap items-center gap-2 text-caption text-ink-3">
          {lead && !b.isMine && <span>Teacher: {lead.name}</span>}
          {b.archived && (
            <Badge tone="neutral" icon={<Archive />}>
              Archived
            </Badge>
          )}
        </div>
      </NextLink>
    </Card>
  );
}

/** /teach/batches: the batches you teach in this workspace (owners and admins see all). */
export async function BatchesPage({ showArchived }: { showArchived: boolean }) {
  const ctx = await getTeacherContext();
  const all = await listBatches(ctx, { includeArchived: true });
  const active = all.filter((b) => !b.archived);
  const archived = all.filter((b) => b.archived);
  const list = showArchived ? archived : active;
  const cohorts = list.filter((b) => b.kind === 'cohort');
  const groups = list.filter((b) => b.kind === 'group');
  const totalStudents = active.reduce((n, b) => n + b.studentCount, 0);

  const newButton = (
    <BatchFormDialog
      trigger={
        <Button variant="primary" iconLeft={<Plus />}>
          New batch
        </Button>
      }
    />
  );

  return (
    <Page>
      <PageHeader
        title={showArchived ? 'Archived batches' : 'Batches'}
        description={
          showArchived
            ? 'Batches you archived. Their students and work are kept; restore one to use it again.'
            : 'Put students into batches so you can schedule, share and plan for a whole batch at once. Invite students with a link, by email or from a CSV file.'
        }
        info="A batch is any group of students. Whole classes are listed first; groups are smaller sets like “Needs support”."
        meta={
          showArchived ? undefined : (
            <span className="text-small text-ink-3">
              {active.length} batch{active.length === 1 ? '' : 'es'} · {totalStudents} student
              {totalStudents === 1 ? '' : 's'} in {ctx.org.name}
            </span>
          )
        }
        backHref={showArchived ? '/teach/batches' : undefined}
        backLabel="Batches"
        actions={showArchived ? undefined : newButton}
      />
      {list.length === 0 ? (
        <EmptyState
          icon={<Users />}
          title={showArchived ? 'No archived batches' : 'No batches yet'}
          description={
            showArchived
              ? 'Archived batches show up here.'
              : 'Create your first batch, then share its invite link so your students can join.'
          }
          action={showArchived ? undefined : newButton}
        />
      ) : (
        <>
          {[
            { label: 'Whole classes', items: cohorts },
            { label: 'Groups', items: groups },
          ].map((g) =>
            g.items.length ? (
              <section key={g.label} aria-label={g.label} className="grid gap-3">
                <h2 className="eyebrow">{g.label}</h2>
                <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
                  {g.items.map((b) => (
                    <BatchCard key={b.id} b={b} />
                  ))}
                </div>
              </section>
            ) : null,
          )}
        </>
      )}
      {!showArchived && archived.length > 0 && (
        <p className="text-small text-ink-3">
          <Link href="/teach/batches?archived=1" variant="muted">
            Show {archived.length} archived batch{archived.length === 1 ? '' : 'es'}
          </Link>
        </p>
      )}
    </Page>
  );
}
