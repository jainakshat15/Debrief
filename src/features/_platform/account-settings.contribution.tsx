import { getTeacherContext } from '@/lib/context';
import type { SettingsSectionProps } from '@/lib/features/types';
import { AccountAndDanger } from './components/settings/danger-zone';

/** Settings → Account: appearance, sign-in and the danger zone. */
export default async function AccountSettingsSection(_props: SettingsSectionProps) {
  const ctx = await getTeacherContext();
  return <AccountAndDanger email={ctx.viewer.email} featureCount={ctx.featureResolution.effective.size} />;
}
