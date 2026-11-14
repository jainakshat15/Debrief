import 'server-only';
import { Grid } from '@/components/ui/grid';
import { Page } from '@/components/ui/page';
import { PageHeader } from '@/components/ui/page-header';
import { Stack } from '@/components/ui/stack';
import { Stat, StatGrid } from '@/components/ui/stat';
import { loadPricingSettings } from '@/lib/billing';
import { formatINR } from '@/lib/money';
import { PAGE_SIZE } from '../../constants';
import { formatCount } from '../../format';
import { listAdminFeatures } from '../../server/features';
import { requireAdminPage } from '../../server/guard';
import { revenueTotals, teacherRevenue } from '../../server/pricing';
import { FeaturePriceTable, PricingSettingsCard, RevenueTable, SampleCostCard } from '../pricing-panels';

export async function PricingPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireAdminPage('/admin/pricing');
  const sp = await searchParams;
  const page = Math.max(1, Math.min(10_000, Number(typeof sp.page === 'string' ? sp.page : 1) || 1));
  const q = typeof sp.q === 'string' ? sp.q.trim().slice(0, 80) : '';
  const [settings, features, totals, revenue] = await Promise.all([
    loadPricingSettings(),
    listAdminFeatures(),
    revenueTotals(),
    teacherRevenue({ limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE, q: q || undefined }),
  ]);
  const avg = totals.teachers ? Math.round(totals.totalPaise / totals.teachers / 100) * 100 : 0;
  return (
    <Page>
      <PageHeader
        eyebrow="Platform admin"
        title="Pricing"
        description="Base fee, per-feature prices and what teachers pay. Prices are in rupees per month."
        info="No payments are collected yet. These prices drive what teachers see while choosing features and the projected revenue below."
      />
      <StatGrid>
        <Stat
          label="Projected monthly revenue"
          value={formatINR(totals.totalPaise)}
          info="Base fee × active teachers + prices of their selected features (not switched off) + tax."
          tone="accent"
        />
        <Stat
          label="From base fees"
          value={formatINR(totals.basePaise)}
          hint={`${formatCount(totals.teachers)} active teachers`}
          info="Base platform fee × active teachers (an active teacher membership, account not suspended)."
        />
        <Stat
          label="From features"
          value={formatINR(totals.featuresPaise)}
          info="Sum of selected feature prices across active teachers."
        />
        <Stat
          label="Average per teacher"
          value={formatINR(avg)}
          info="Projected monthly revenue ÷ active teachers, tax included."
        />
      </StatGrid>
      <Grid cols="main">
        <Stack gap="lg">
          <FeaturePriceTable
            rows={features.map((f) => ({
              key: f.key,
              status: f.status,
              pricePaise: f.pricePaise,
              defaultPricePaise: f.defaultPricePaise,
              adopters: f.adopters,
            }))}
          />
          <RevenueTable
            rows={revenue.rows}
            total={revenue.total}
            page={page}
            pageCount={Math.ceil(revenue.total / PAGE_SIZE)}
          />
        </Stack>
        <Stack gap="lg">
          <PricingSettingsCard baseFeePaise={settings.baseFeePaise} taxRateBps={settings.taxRateBps} />
          <SampleCostCard settings={settings} />
        </Stack>
      </Grid>
    </Page>
  );
}
