import type { SettingsSectionProps } from '@/lib/features/types';
import { ProfileSettings } from './components/settings/profile-settings';
import { loadTeacherAccount } from './server/account';

/** Settings → Profile: name, role, institution type, boards/exams, subjects, time zone. */
export default async function ProfileSettingsSection({ userId }: SettingsSectionProps) {
  const a = await loadTeacherAccount(userId);
  return (
    <ProfileSettings
      initial={{
        name: a.name,
        title: a.title ?? '',
        subjects: a.subjects,
        exams: a.exams,
        institutionKind: a.institutionKind ?? '',
        timeZone: a.timeZone,
      }}
    />
  );
}
