import 'server-only';
import { recallEnabled } from '@/lib/recall';
import { Page } from '@/components/ui/page';
import { PageHeader } from '@/components/ui/page-header';
import { Stat, StatGrid } from '@/components/ui/stat';
import { DEFAULT_TIME_ZONE, fromZonedDateTime } from '@/lib/dates';
import { zDateKey } from '@/lib/validation';
import { PAGE_SIZE } from '../../constants';
import { formatCount } from '../../format';
import { auditFilterOptions, listAudit } from '../../server/audit-log';
import { requireAdminPage } from '../../server/guard';
import { problemJobs, queueHealth, recentWebhooks } from '../../server/jobs';
import { SimpleBars } from '../charts';
import { AuditTable, ProblemJobsTable, WebhooksTable } from '../ops-panels';
import type { RawSearchParams } from './usage-page';

function first(v: string | string[] | undefined) {
  return Array.isArray(v) ? v[0] : v;
}

function pageOf(sp: RawSearchParams) {
  return Math.max(1, Math.min(10_000, Number(first(sp.page) ?? 1) || 1));
}

function waitLabel(sec: number) {
  if (sec < 60) return `${sec} s`;
  if (sec < 3600) return `${Math.round(sec / 60)} min`;
  return `${Math.round(sec / 3600)} h`;
}

export async function JobsPage({ searchParams }: { searchParams: Promise<RawSearchParams> }) {
  await requireAdminPage('/admin/jobs');
  const bot = recallEnabled();
  const sp = await searchParams;
  const jobsRaw = first(sp.jobs);
  const filter = jobsRaw === 'failed' || jobsRaw === 'dead' ? jobsRaw : 'all';
  const failedHooks = first(sp.hooks) === 'failed';
  const page = pageOf(sp);
  const [health, problems, hooks] = await Promise.all([
    queueHealth(),
    problemJobs({
      limit: PAGE_SIZE,
      offset: (page - 1) * PAGE_SIZE,
      status: filter === 'all' ? undefined : filter,
    }),
    recentWebhooks({ limit: 30, offset: 0, failedOnly: failedHooks }),
  ]);
  return (
    <Page>
      <PageHeader
        eyebrow="Platform admin"
        title={bot ? 'Jobs and webhooks' : 'Jobs'}
        description={
          bot
            ? 'Background work (bots, transcripts, summaries, emails) and deliveries from Recall.ai.'
            : 'Background work: recordings, summaries, reminders and emails.'
        }
        info="Jobs run on the worker, or on the cron route in serverless deployments. Retries are automatic; you only need to act on jobs that gave up."
      />
      <StatGrid className="sm:grid-cols-3">
        <Stat
          label="Queued"
          value={formatCount(health.byStatus.queued)}
          info="Jobs waiting to run (including ones scheduled for later)."
        />
        <Stat
          label="Running"
          value={formatCount(health.byStatus.running)}
          tone="info"
          info="Jobs a worker is running right now."
        />
        <Stat
          label="Waiting too long"
          value={formatCount(health.overdue)}
          hint={health.overdue ? `oldest ${waitLabel(health.oldestWaitSec)}` : undefined}
          tone={health.overdue ? 'warning' : undefined}
          info="Jobs that were due more than a minute ago and haven’t started. If this grows, the worker or cron isn’t running."
        />
        <Stat
          label="Failures, 24 h"
          value={formatCount(health.failures24h)}
          tone={health.failures24h ? 'warning' : undefined}
          info="Jobs that failed (and will retry) or gave up in the last 24 hours."
        />
        <Stat
          label="Gave up"
          value={formatCount(health.byStatus.dead)}
          tone={health.byStatus.dead ? 'danger' : undefined}
          info="Jobs that used every attempt. Retry them after fixing the cause."
        />
        {bot && (
          <Stat
            label="Webhooks, 24 h"
            value={formatCount(hooks.received24h)}
            hint={`${formatCount(hooks.failures7d)} failed in 7 d`}
            info="Recall.ai deliveries received in the last 24 hours; failures are counted over 7 days."
          />
        )}
      </StatGrid>
      <ProblemJobsTable
        rows={problems.rows.map((r) => ({
          ...r,
          updatedAt: r.updatedAt.toISOString(),
          runAt: r.runAt.toISOString(),
        }))}
        page={page}
        pageCount={Math.ceil(problems.total / PAGE_SIZE)}
        filter={filter}
      />
      {health.byName.length > 0 && (
        <SimpleBars
          title="Jobs by type, last 7 days"
          info="Jobs created or updated in the last 7 days, per job name."
          data={health.byName
            .slice(0, 10)
            .map((n) => ({ label: n.name, value: n.queued + n.running + n.succeeded + n.failed + n.dead }))}
        />
      )}
      {bot && (
        <WebhooksTable
          failedOnly={failedHooks}
          rows={hooks.rows.map((h) => ({
            id: h.id,
            provider: h.provider,
            eventType: h.eventType,
            status: h.status,
            error: h.error,
            receivedAt: h.receivedAt.toISOString(),
            processedAt: h.processedAt ? h.processedAt.toISOString() : null,
          }))}
        />
      )}
    </Page>
  );
}

export async function AuditPage({ searchParams }: { searchParams: Promise<RawSearchParams> }) {
  await requireAdminPage('/admin/audit');
  const sp = await searchParams;
  const page = pageOf(sp);
  const area = first(sp.area)?.slice(0, 40);
  const actor = first(sp.actor);
  const target = first(sp.target)?.slice(0, 40);
  const since = zDateKey.safeParse(first(sp.since));
  const [list, options] = await Promise.all([
    listAudit({
      action: area ? `${area}.` : undefined,
      actorId: actor && /^usr_[a-z0-9]+$/i.test(actor) ? actor : undefined,
      targetType: target || undefined,
      from: since.success ? fromZonedDateTime(since.data, '00:00', DEFAULT_TIME_ZONE) : undefined,
      limit: PAGE_SIZE,
      offset: (page - 1) * PAGE_SIZE,
    }),
    auditFilterOptions(),
  ]);
  return (
    <Page width="wide">
      <PageHeader
        eyebrow="Platform admin"
        title="Audit log"
        description={`${formatCount(list.total)} recorded change${list.total === 1 ? '' : 's'}: who changed what, and when.`}
      />
      <AuditTable
        rows={list.rows.map((r) => ({
          id: r.id,
          action: r.action,
          targetType: r.targetType,
          targetId: r.targetId,
          diff: r.diff,
          actorName: r.actorName,
          orgName: r.orgName,
          createdAt: r.createdAt.toISOString(),
        }))}
        page={page}
        pageCount={Math.ceil(list.total / PAGE_SIZE)}
        areas={options.areas}
        actors={options.actors}
        targetTypes={options.targetTypes}
      />
    </Page>
  );
}
