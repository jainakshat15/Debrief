import 'server-only';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Grid } from '@/components/ui/grid';
import { Page } from '@/components/ui/page';
import { PageHeader } from '@/components/ui/page-header';
import { Stat, StatGrid } from '@/components/ui/stat';
import { FEATURE_CATALOG } from '@/lib/features/catalog';
import { isFeatureKey } from '@/lib/features/keys';
import { PAGE_SIZE, USAGE_EVENTS } from '../../constants';
import { formatCount, formatHours, formatUsd } from '../../format';
import { resolveRange } from '../../range';
import { usageFilterSchema, type UsageFilter } from '../../schemas';
import { requireAdminPage } from '../../server/guard';
import { aiBreakdown, featureAdoption, instituteOptions, teacherUsage } from '../../server/usage';
import { SimpleBars } from '../charts';
import { TeacherUsageTable, UsageFilters } from '../usage-panels';

export type RawSearchParams = Record<string, string | string[] | undefined>;

export function parseUsageFilter(sp: RawSearchParams): UsageFilter {
  const flat = Object.fromEntries(Object.entries(sp).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]));
  return usageFilterSchema.parse(flat);
}

/** Query string that keeps the range and institute (for drill-down links and CSV export). */
export function rangeQuery(f: UsageFilter, extra: Record<string, string | undefined> = {}): string {
  const p = new URLSearchParams();
  if (f.range !== '30d') p.set('range', f.range);
  if (f.range === 'custom') {
    if (f.from) p.set('from', f.from);
    if (f.to) p.set('to', f.to);
  }
  if (f.org) p.set('org', f.org);
  for (const [k, v] of Object.entries(extra)) if (v) p.set(k, v);
  const s = p.toString();
  return s ? `?${s}` : '';
}

/** "anthropic/claude-sonnet-5.5" → "claude-sonnet-5.5" (the provider is obvious from the name). */
export function modelLabel(id: string): string {
  return id.includes('/') ? id.slice(id.indexOf('/') + 1) : id;
}

export function featureLabel(key: string): string {
  return isFeatureKey(key) ? FEATURE_CATALOG[key].name : key === 'platform' ? 'Platform (admin tests)' : key;
}

export async function UsagePage({ searchParams }: { searchParams: Promise<RawSearchParams> }) {
  await requireAdminPage('/admin/usage');
  const f = parseUsageFilter(await searchParams);
  const range = resolveRange(f);
  const [institutes, usage, ai, adoption] = await Promise.all([
    instituteOptions(),
    teacherUsage(range, { ...f, limit: PAGE_SIZE, offset: (f.page - 1) * PAGE_SIZE }),
    aiBreakdown(range, { orgId: f.org }),
    featureAdoption(),
  ]);
  const t = usage.totals;
  const exportQuery = rangeQuery(f, { q: f.q, sort: f.sort, dir: f.dir });
  return (
    <Page width="wide">
      <PageHeader
        eyebrow="Platform admin"
        title="Usage"
        description={`Usage by each teacher and their students · ${range.label} (${range.fromKey} to ${range.toKey}, India time).`}
        info="Activity comes from usage events that every feature records; AI numbers come from the metered log of every AI call. Click a teacher to see their students."
      />
      <UsageFilters
        institutes={institutes}
        fromKey={range.fromKey}
        toKey={range.toKey}
        exportHref={`/admin/usage/export${exportQuery}`}
      />
      <StatGrid>
        <Stat
          label="Teachers"
          value={formatCount(t.teachers)}
          info="Active teacher accounts that match the filters (an active teacher membership, not suspended), whether or not they did anything in the range."
          tone="accent"
        />
        <Stat
          label="Students"
          value={formatCount(t.students)}
          hint={`${formatCount(t.activeStudents)} active in range`}
          info="Students actively enrolled in these teachers’ batches today, added up per teacher (a student taught by two teachers counts twice). “Active” = did at least one recorded thing (attended, took a quiz, submitted, asked) in the range."
          tone="info"
        />
        <Stat
          label="Classes"
          value={formatCount(t.classes)}
          hint={`${formatCount(t.classesRecorded)} recorded`}
          info={`Classes scheduled to start in the range (cancelled ones excluded). “Recorded” counts finished recordings (event "${USAGE_EVENTS.classRecorded}").`}
        />
        <Stat
          label="Recording hours"
          value={formatHours(t.recordingMinutes)}
          info="Total length of recordings that finished in the range."
          tone="success"
        />
        <Stat
          label="AI cost"
          value={formatUsd(t.aiCostMicroUsd)}
          hint={`${formatCount(t.aiTokens)} tokens`}
          info="OpenRouter cost and tokens of AI calls attributed to these teachers in the range (their own and work done for their students)."
          tone="warning"
        />
      </StatGrid>

      <Card>
        <CardHeader
          title="By teacher"
          description="Sort by any column. Click a teacher to see their students’ activity, feature use over time and AI by model."
          info="Monthly price = base fee + their selected features that aren’t switched off + tax."
        />
        <CardBody>
          <TeacherUsageTable
            rows={usage.rows.map((r) => ({
              ...r,
              lastActiveAt: r.lastActiveAt ? r.lastActiveAt.toISOString() : null,
            }))}
            page={f.page}
            pageCount={Math.ceil(usage.total / PAGE_SIZE)}
            sort={f.sort}
            dir={f.dir}
            drillQuery={rangeQuery(f)}
          />
        </CardBody>
      </Card>

      <Grid cols={3}>
        <SimpleBars
          title="AI cost by feature"
          info="OpenRouter cost of AI calls per feature in the range."
          data={ai.byFeature.slice(0, 8).map((r) => ({ label: featureLabel(r.key), value: r.costMicroUsd }))}
          unit="usd"
        />
        <SimpleBars
          title="AI cost by model"
          info="OpenRouter cost of AI calls per model in the range."
          data={ai.byModel.slice(0, 8).map((r) => ({ label: modelLabel(r.key), value: r.costMicroUsd }))}
          unit="usd"
        />
        <SimpleBars
          title="Feature adoption"
          info="Active teachers who selected each feature (right now, not limited to the date range)."
          data={adoption.slice(0, 10).map((r) => ({ label: r.name, value: r.teachers }))}
        />
      </Grid>
    </Page>
  );
}
