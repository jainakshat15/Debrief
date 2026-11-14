import { getTeacherContext } from '@/lib/context';
import { isEnabled } from '@/lib/features';
import type { SettingsSectionProps } from '@/lib/features/types';
import { ThresholdsForm } from './components/thresholds-form';
import { getThresholds } from './server/service';

/** Teacher settings section: falling-behind thresholds. */
export default async function ThresholdsSettings({ userId, orgId }: SettingsSectionProps) {
  const ctx = await getTeacherContext();
  if (ctx.userId !== userId || ctx.orgId !== orgId || !isEnabled(ctx, 'student_insights')) return null;
  return <ThresholdsForm initial={await getThresholds(ctx)} />;
}
