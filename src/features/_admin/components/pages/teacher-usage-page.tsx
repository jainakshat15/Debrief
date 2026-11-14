import 'server-only';
import { notFound } from 'next/navigation';
import { Badge } from '@/components/ui/badge';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { DescriptionList } from '@/components/ui/description-list';
import { Grid } from '@/components/ui/grid';
import { Link } from '@/components/ui/link';
import { Page } from '@/components/ui/page';
import { PageHeader } from '@/components/ui/page-header';
import { Stat, StatGrid } from '@/components/ui/stat';
import { FEATURE_CATALOG } from '@/lib/features/catalog';
import { formatINR } from '@/lib/money';
import { PAGE_SIZE } from '../../constants';
import { formatCount, formatHours, formatUsd } from '../../format';
import { resolveRange } from '../../range';
import { checkAiBudget } from '../../server/ai';
import { requireAdminPage } from '../../server/guard';
import {
  instituteOptions,
  aiBreakdown,
  teacherFeatureTimeline,
  teacherStudents,
  teacherSummary,
  teacherUsage,
} from '../../server/usage';
import { SimpleBars, TrendChart } from '../charts';
import { FeatureChips, StudentActivityTable, UsageFilters } from '../usage-panels';
import { featureLabel, modelLabel, parseUsageFilter, rangeQuery, type RawSearchParams } from './usage-page';

export async function TeacherUsagePage({
  params,
  searchParams,
}: {
  params: Promise<{ teacherId: string }>;
  searchParams: Promise<RawSearchParams>;
}) {
  const { teacherId } = await params;
  await requireAdminPage(`/admin/usage/${teacherId}`);
  if (!/^usr_[a-z0-9]+$/i.test(teacherId)) notFound();
  const f = parseUsageFilter(await searchParams);
  const range = resolveRange(f);
  const summary = await teacherSummary(teacherId);
  if (!summary) notFound();
  const [institutes, usage, students, timeline, ai, budget] = await Promise.all([
    instituteOptions(),
    teacherUsage(range, { ...f, q: undefined, teacher: teacherId, limit: 1, offset: 0 }),
    teacherStudents(teacherId, range, { orgId: f.org, limit: PAGE_SIZE, offset: (f.page - 1) * PAGE_SIZE }),
    teacherFeatureTimeline(teacherId, range, f.org ?? null),
    aiBreakdown(range, { orgId: f.org, teacherId }),
    checkAiBudget(teacherId),
  ]);
  const row = usage.rows[0];
  const top = timeline.series.slice(0, 4);
  return (
    <Page width="wide">
      <PageHeader
        backHref={`/admin/usage${rangeQuery(f)}`}
        backLabel="Usage"
        eyebrow="Teacher usage"
        title={summary.name}
        description={`${summary.email} · ${range.label} (${range.fromKey} to ${range.toKey})`}
        meta={summary.disabled ? <Badge tone="danger">Suspended</Badge> : undefined}
        actions={<Link href={`/admin/users/${teacherId}`}>Account and workspaces</Link>}
      />
      <UsageFilters
        institutes={institutes}
        fromKey={range.fromKey}
        toKey={range.toKey}
        exportHref={`/admin/usage/export${rangeQuery(f, { teacher: teacherId })}`}
        showSearch={false}
      />
      <StatGrid>
        <Stat
          label="Students"
          value={formatCount(row?.students ?? 0)}
          hint={`${formatCount(row?.activeStudents ?? 0)} active in range`}
          info="Students actively enrolled in this teacher’s batches today; active = at least one recorded activity in the range."
          tone="info"
        />
        <Stat
          label="Classes"
          value={formatCount(row?.classes ?? 0)}
          hint={`${formatCount(row?.classesRecorded ?? 0)} recorded`}
          info="Classes scheduled to start in the range (not cancelled), and finished recordings."
        />
        <Stat
          label="Recording hours"
          value={formatHours(row?.recordingMinutes ?? 0)}
          info="Total length of their recordings that finished in the range."
          tone="success"
        />
        <Stat
          label="AI cost"
          value={formatUsd(row?.aiCostMicroUsd ?? 0)}
          hint={`${formatCount(row?.aiTokens ?? 0)} tokens`}
          info="OpenRouter cost and tokens of AI calls attributed to this teacher in the range."
          tone="warning"
        />
        <Stat
          label="Monthly price"
          value={formatINR(row?.monthlyPricePaise ?? 0)}
          hint={`${formatCount(summary.features.length)} features selected`}
          info="Base fee + selected features that aren’t switched off + tax."
          tone="accent"
        />
      </StatGrid>

      <Grid cols="main">
        <TrendChart
          title="Feature use over time"
          info="Usage events per day for this teacher and their students, for the four most-used features in the range."
          days={timeline.days}
          series={top.map((s) => ({ id: s.key, label: s.name, values: s.values }))}
        />
        <Card>
          <CardHeader
            title="Account"
            info="Read-only summary of what this teacher sees. Change features in their settings or on the Features page."
          />
          <CardBody>
            <DescriptionList
              items={[
                {
                  term: 'Workspaces',
                  description: summary.workspaces.length
                    ? summary.workspaces.map((w) => `${w.name} (${w.roles.join(', ')})`).join(' · ')
                    : 'None',
                },
                { term: 'AI tier', description: summary.aiTier ?? 'Standard (default)' },
                {
                  term: 'AI budget this month',
                  description:
                    budget.state === 'no_cap'
                      ? 'No cap'
                      : `${formatUsd(budget.spentMicroUsd)} of ${formatUsd(budget.capMicroUsd)}${budget.state === 'over' ? ' — AI paused' : budget.state === 'warning' ? ' — close to cap' : ''}`,
                  info: 'Spend since the 1st against their cap. Set caps on the AI models page.',
                },
                {
                  term: 'Features',
                  description: <FeatureChips names={summary.features.map((k) => FEATURE_CATALOG[k].name)} />,
                },
              ]}
            />
          </CardBody>
        </Card>
      </Grid>

      <Card>
        <CardHeader
          title="Students"
          description={`${formatCount(students.total)} student${students.total === 1 ? '' : 's'} in this teacher’s batches, most active first.`}
          info="Sign-ins count new sessions in the range. Classes attended, quizzes, submissions and questions count the student’s recorded activity in this teacher’s classes in the range."
        />
        <CardBody>
          <StudentActivityTable
            rows={students.rows.map((s) => ({
              ...s,
              lastActiveAt: s.lastActiveAt ? s.lastActiveAt.toISOString() : null,
            }))}
            page={f.page}
            pageCount={Math.ceil(students.total / PAGE_SIZE)}
          />
        </CardBody>
      </Card>

      <Grid cols={2}>
        <SimpleBars
          title="AI by feature"
          info="OpenRouter cost of this teacher’s AI calls per feature in the range."
          data={ai.byFeature.map((r) => ({ label: featureLabel(r.key), value: r.costMicroUsd }))}
          unit="usd"
        />
        <SimpleBars
          title="AI by model"
          info="OpenRouter cost of this teacher’s AI calls per model in the range."
          data={ai.byModel.map((r) => ({ label: modelLabel(r.key), value: r.costMicroUsd }))}
          unit="usd"
        />
      </Grid>
    </Page>
  );
}
