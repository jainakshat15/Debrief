import 'server-only';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Grid } from '@/components/ui/grid';
import { Page } from '@/components/ui/page';
import { PageHeader } from '@/components/ui/page-header';
import { Stack } from '@/components/ui/stack';
import { Stat, StatGrid } from '@/components/ui/stat';
import {
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { AI_TASK_KIND_LABELS, AI_TASK_KINDS_LIST } from '../../constants';
import { formatCount, formatPerMillion, formatUsd } from '../../format';
import { resolveRange } from '../../range';
import { listTierRows, loadAiBudgetSettings, teacherBudgets } from '../../server/ai';
import { betaCandidates } from '../../server/features';
import { requireAdminPage } from '../../server/guard';
import { blendedPerMillion, getModelCatalog } from '../../server/models';
import { aiBreakdown } from '../../server/usage';
import { BudgetSettingsCard, ModelCatalogBar, TeacherBudgetsCard, TierCard } from '../ai-panels';
import { SimpleBars } from '../charts';
import { featureLabel, modelLabel } from './usage-page';

export async function AiPage() {
  await requireAdminPage('/admin/ai');
  const month = resolveRange({ range: 'month' });
  const [tiers, catalog, budget, budgets, people, breakdown] = await Promise.all([
    listTierRows(),
    getModelCatalog(),
    loadAiBudgetSettings(),
    teacherBudgets(),
    betaCandidates(),
    aiBreakdown(month, {}),
  ]);
  const byId = new Map(catalog.models.map((m) => [m.id, m]));
  const activeCount = tiers.filter((t) => t.active).length;
  const spend = breakdown.byModel.reduce((s, r) => s + r.costMicroUsd, 0);
  const tokens = breakdown.byModel.reduce((s, r) => s + r.totalTokens, 0);
  return (
    <Page>
      <PageHeader
        eyebrow="Platform admin"
        title="AI models"
        description="Map each tier to an OpenRouter model for every kind of task, choose which tiers teachers may pick, and cap AI spend."
        info="Teachers choose a tier (Economy, Standard, Premium); every AI call uses the model you map here for that tier and task kind. Changes apply to the next call."
      />
      <StatGrid>
        <Stat
          label="AI spend this month"
          value={formatUsd(spend)}
          info="OpenRouter cost of every AI call since the 1st (India time)."
          tone="warning"
        />
        <Stat
          label="Tokens this month"
          value={formatCount(tokens)}
          info="Input + output tokens across all AI calls this month."
        />
        <Stat
          label="Tiers available"
          value={`${activeCount} of ${tiers.length}`}
          info="Tiers teachers can pick in Settings. Hidden tiers fall back to the closest available one."
        />
        <Stat
          label="Teachers over cap"
          value={formatCount(budgets.filter((b) => b.state === 'over').length)}
          tone={budgets.some((b) => b.state === 'over') ? 'danger' : undefined}
          info="Teachers whose AI spend this month reached their cap. Their AI features are paused until next month."
          href="#budgets"
        />
      </StatGrid>

      <Card>
        <CardHeader
          title="Cost per 1M tokens by tier"
          info="Blended price per million tokens of the mapped model (3 parts input to 1 part output, typical for summaries), from OpenRouter’s list prices."
        />
        <CardBody>
          <TableContainer stickyFirstColumn>
            <Table className="min-w-[520px]">
              <TableHeader>
                <TableRow>
                  <TableHead>Tier</TableHead>
                  {AI_TASK_KINDS_LIST.map((k) => (
                    <TableHead key={k} align="right">
                      {AI_TASK_KIND_LABELS[k].label}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {tiers.map((t) => (
                  <TableRow key={t.key}>
                    <TableCell>
                      <span className="font-semibold">{t.label}</span>
                      {!t.active && <span className="ml-2 text-caption text-ink-3">(hidden)</span>}
                    </TableCell>
                    {AI_TASK_KINDS_LIST.map((k) => {
                      const per = blendedPerMillion(byId.get(t.models[k]));
                      return (
                        <TableCell key={k} numeric>
                          {per === null ? '—' : formatPerMillion(per / 1_000_000)}
                          <span className="block text-caption text-ink-3">{t.models[k]}</span>
                        </TableCell>
                      );
                    })}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        </CardBody>
      </Card>

      <ModelCatalogBar
        source={catalog.source}
        fetchedAt={catalog.fetchedAt ? catalog.fetchedAt.toISOString() : null}
        error={catalog.error}
        count={catalog.models.length}
      />

      <Grid cols={2}>
        {tiers.map((t) => (
          <TierCard key={t.key} tier={t} models={catalog.models} activeCount={activeCount} />
        ))}
      </Grid>

      <Grid cols="main">
        <Stack gap="lg">
          <TeacherBudgetsCard rows={budgets} teachers={people.teachers} />
          <Grid cols={2}>
            <SimpleBars
              title="Spend by feature this month"
              info="OpenRouter cost of AI calls per feature since the 1st."
              data={breakdown.byFeature
                .slice(0, 8)
                .map((r) => ({ label: featureLabel(r.key), value: r.costMicroUsd }))}
              unit="usd"
            />
            <SimpleBars
              title="Spend by model this month"
              info="OpenRouter cost of AI calls per model since the 1st."
              data={breakdown.byModel
                .slice(0, 8)
                .map((r) => ({ label: modelLabel(r.key), value: r.costMicroUsd }))}
              unit="usd"
            />
          </Grid>
        </Stack>
        <BudgetSettingsCard defaultMicroUsd={budget.defaultMicroUsd} warnPct={budget.warnPct} />
      </Grid>
    </Page>
  );
}
