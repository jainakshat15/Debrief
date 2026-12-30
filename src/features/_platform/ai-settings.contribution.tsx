import { loadAiTiers } from '@/lib/ai/tiers';
import { getTeacherContext } from '@/lib/context';
import { LLMS } from '@/lib/desktop/llms';
import type { SettingsSectionProps } from '@/lib/features/types';
import { AiSettings } from './components/ai/ai-settings';
import { AiTierSettings } from './components/settings/ai-tier-settings';
import { loadTeacherAccount } from './server/account';
import { listAiConnections, platformAiFor } from './server/ai-connections';

/** Settings → AI: free on the teacher's computer, or with their own key. Also the quality of the platform's AI, if any. */
export default async function AiSettingsSection({ userId }: SettingsSectionProps) {
  const ctx = await getTeacherContext();
  const [connections, platform] = await Promise.all([
    listAiConnections(userId),
    platformAiFor(userId, ctx.org.type === 'institute' ? ctx.orgId : null),
  ]);
  const own = connections.some((c) => c.active);
  return (
    <div className="grid gap-8">
      <AiSettings connections={connections} platform={platform} llms={LLMS} />
      {platform && !own && <PlatformQuality userId={userId} maxTier={ctx.org.aiMaxTier} />}
    </div>
  );
}

async function PlatformQuality({ userId, maxTier }: { userId: string; maxTier: string | null }) {
  const [tiers, account] = await Promise.all([loadAiTiers(), loadTeacherAccount(userId)]);
  const cap = tiers.find((t) => t.key === maxTier);
  return (
    <section className="grid gap-3">
      <h2 className="text-h3">Quality of the included AI</h2>
      <AiTierSettings
        tiers={tiers.map((t) => ({ key: t.key, label: t.label, description: t.description, rank: t.rank }))}
        current={account.aiTier}
        cap={cap ? { label: cap.label, rank: cap.rank } : null}
      />
    </section>
  );
}
