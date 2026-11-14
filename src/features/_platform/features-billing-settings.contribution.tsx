import { getTeacherContext } from '@/lib/context';
import { FEATURE_KEYS } from '@/lib/features/keys';
import type { SettingsSectionProps } from '@/lib/features/types';
import { FeatureSettings } from './components/settings/feature-settings';
import { loadFeaturePicker } from './server/account';

/** Settings → Features and billing: the feature picker with live price. */
export default async function FeaturesBillingSettingsSection({ userId, orgId }: SettingsSectionProps) {
  const [ctx, data] = await Promise.all([getTeacherContext(), loadFeaturePicker(userId, orgId)]);
  const blocked = FEATURE_KEYS.filter((k) => data.resolution.states[k].reason === 'institute_blocked');
  return <FeatureSettings data={data} workspaceName={ctx.org.name} blocked={blocked} />;
}
