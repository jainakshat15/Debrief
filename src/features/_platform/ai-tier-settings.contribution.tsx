import { loadAiTiers } from '@/lib/ai/tiers';
import { getTeacherContext } from '@/lib/context';
import type { SettingsSectionProps } from '@/lib/features/types';
import { AiTierSettings } from './components/settings/ai-tier-settings';
import { loadTeacherAccount } from './server/account';

/** Settings → AI quality: economy / standard / premium, capped by the institute. */
export default async function AiTierSettingsSection({ userId }: SettingsSectionProps) {
  const [ctx, tiers, account] = await Promise.all([
    getTeacherContext(),
    loadAiTiers(),
    loadTeacherAccount(userId),
  ]);
  const cap = ctx.org.aiMaxTier ? tiers.find((t) => t.key === ctx.org.aiMaxTier) : undefined;
  return (
    <AiTierSettings
      tiers={tiers.map((t) => ({ key: t.key, label: t.label, description: t.description, rank: t.rank }))}
      current={account.aiTier}
      cap={cap ? { label: cap.label, rank: cap.rank } : null}
    />
  );
}
