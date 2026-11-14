import { getViewer } from '@/lib/context';
import type { SettingsSectionProps } from '@/lib/features/types';
import { WorkspacesSettings } from './components/settings/workspaces-settings';
import { invitesForEmail } from './server/invites';

/** Settings → Workspaces: personal + institutes, switch, leave, open invites, create an institute. */
export default async function WorkspacesSettingsSection({ orgId }: SettingsSectionProps) {
  const viewer = await getViewer();
  const invites = await invitesForEmail(viewer.email);
  return (
    <WorkspacesSettings
      workspaces={viewer.memberships
        .filter((m) => m.roles.some((r) => r !== 'student'))
        .map((m) => ({
          orgId: m.orgId,
          name: m.orgName,
          type: m.orgType,
          roles: m.roles.filter((r) => r !== 'student'),
          slug: m.orgSlug,
          active: m.orgId === orgId,
        }))}
      invites={invites
        .filter((i) => !viewer.memberships.some((m) => m.orgName === i.orgName && m.roles.includes(i.role)))
        .map((i) => ({ id: i.id, orgName: i.orgName, role: i.role, inviterName: i.inviterName, url: i.url }))}
    />
  );
}
