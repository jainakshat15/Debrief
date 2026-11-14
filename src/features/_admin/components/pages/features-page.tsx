import 'server-only';
import { Page } from '@/components/ui/page';
import { PageHeader } from '@/components/ui/page-header';
import { Stat, StatGrid } from '@/components/ui/stat';
import { formatCount } from '../../format';
import { betaCandidates, listAdminFeatures } from '../../server/features';
import { requireAdminPage } from '../../server/guard';
import { FeaturesBoard } from '../features-board';

export async function FeaturesPage() {
  await requireAdminPage('/admin/features');
  const [features, candidates] = await Promise.all([listAdminFeatures(), betaCandidates()]);
  const count = (s: string) => features.filter((f) => f.status === s).length;
  return (
    <Page>
      <PageHeader
        eyebrow="Platform admin"
        title="Features"
        description="Roll features out one by one: off, beta for chosen teachers and workspaces, or on for everyone. Prices are per month."
        info="Turning a feature off hides it everywhere immediately — nav, pages, actions, jobs and the student side. Data is kept, so turning it back on restores everything."
      />
      <StatGrid>
        <Stat
          label="On for everyone"
          value={formatCount(count('on'))}
          tone="success"
          info="Features every teacher can choose in Settings → Features."
        />
        <Stat
          label="In beta"
          value={formatCount(count('beta'))}
          tone="info"
          info="Features only allow-listed teachers and workspaces can use."
        />
        <Stat
          label="Off"
          value={formatCount(count('off'))}
          tone="neutral"
          info="Features nobody can use. New features start off."
        />
      </StatGrid>
      <FeaturesBoard features={features} candidates={candidates} />
    </Page>
  );
}
