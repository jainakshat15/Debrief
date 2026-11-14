import { getTeacherContext } from '@/lib/context';
import type { SettingsSectionProps } from '@/lib/features/types';
import { PreferencesForm } from './components/preferences-form';
import { preferenceLines } from './components/notifications-page';

/** Teacher settings → Notifications (only rendered while `notifications` is effective). */
export default async function NotificationSettingsSection({ userId }: SettingsSectionProps) {
  const ctx = await getTeacherContext();
  if (!ctx.features.has('notifications') || ctx.userId !== userId) return null;
  const prefs = await preferenceLines(userId, 'teacher', ctx.features);
  return <PreferencesForm lines={prefs.lines} dailyDigest={prefs.dailyDigest} />;
}
