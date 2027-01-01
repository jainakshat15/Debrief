import 'server-only';
import { connection } from 'next/server';
import { eq } from 'drizzle-orm';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { AppShell, SIDEBAR_COOKIE, type AccountItem, type Workspace } from '@/components/shell';
import { ViewerLocaleProvider } from '@/components/ui';
import { organizations } from '@/db/schema';
import { teacherNavBadges, withNavBadges } from '@/features/dashboard';
import { recorderSeen } from '@/features/recording';
import { GetTools } from '@/features/recording/ui';
import { getNav } from '@/features/registry';
import { getOptionalViewer, getTeacherContext, teachingWorkspaces, type Viewer } from '@/lib/context';
import { getDb } from '@/lib/db';
import { FeaturesProvider } from '@/lib/features/client';
import { matchesPrefix, signInUrlFor } from '@/lib/request-path';
import { getRequestUrlPath } from '@/lib/routes';
import { switchWorkspaceAction } from '../actions/account';
import { routeFeatureTable } from '../route-features';
import { loadTeacherAccount } from '../server/account';
import { CHANGELOG } from '@/lib/desktop/releases';
import { AppActivity } from '../components/app/app-activity';
import { AppUpdateCard } from '../components/app/app-update-card';
import { ActionToasts } from './action-toasts';
import { toShellNav } from './nav';
import { RouteGuard } from './route-guard';
import { SectionFrame } from './section-frame';
import { AssistantSlot, NotificationsSlot } from './slots';

const RELEASES = CHANGELOG.map((e) => e.version);
const ONBOARDING_PATH = '/teach/onboarding';

export function workspacesOf(viewer: Viewer, roles: 'teaching' | 'all' = 'teaching'): Workspace[] {
  const list = roles === 'teaching' ? teachingWorkspaces(viewer) : viewer.memberships;
  return list.map((m) => ({
    id: m.orgId,
    name: m.orgType === 'personal' ? 'Personal workspace' : m.orgName,
    type: m.orgType,
    role: m.roles.includes('owner')
      ? 'owner'
      : m.roles.includes('admin')
        ? 'admin'
        : m.roles.includes('teacher')
          ? 'teacher'
          : 'student',
    subtitle: m.orgType === 'personal' ? viewer.name : undefined,
    brandColor: m.brandColor,
  }));
}

/** "Switch to student view", institute consoles, admin console: links shared by the teacher and student shells. */
export function crossRoleLinks(viewer: Viewer, current: 'teacher' | 'student'): AccountItem[] {
  const items: AccountItem[] = [];
  const isStudent = viewer.memberships.some((m) => m.roles.includes('student'));
  const isTeacher = teachingWorkspaces(viewer).length > 0;
  if (current === 'teacher' && isStudent)
    items.push({ id: 'role-student', label: 'Switch to student view', href: '/learn', icon: 'Users' });
  if (current === 'student' && isTeacher)
    items.push({
      id: 'role-teacher',
      label: 'Switch to teacher view',
      href: '/teach',
      icon: 'GraduationCap',
    });
  for (const m of viewer.memberships) {
    if (m.orgType === 'institute' && (m.roles.includes('owner') || m.roles.includes('admin')))
      items.push({
        id: `inst-${m.orgId}`,
        label: `${m.orgName} console`,
        href: `/institute/${m.orgSlug}`,
        icon: 'Building2',
      });
  }
  if (viewer.isPlatformAdmin)
    items.push({ id: 'admin', label: 'Admin console', href: '/admin', icon: 'Flag' });
  return items;
}

/**
 * The /teach frame: sign-in check, onboarding gate (everything except /teach/onboarding goes to onboarding until
 * setup is done), then the AppShell with nav from the registry filtered by the teacher's effective features.
 */
export async function TeacherShell({ children }: { children: ReactNode }) {
  // Request-time only: never prerender a session read.
  await connection();
  const [viewer, path] = await Promise.all([getOptionalViewer(), getRequestUrlPath()]);
  if (!viewer) redirect(signInUrlFor(path ?? '/teach'));
  const account = await loadTeacherAccount(viewer.userId);
  const teaches = teachingWorkspaces(viewer).length > 0;
  const ready = teaches && account.onboarded;

  if (!ready) {
    // Server-side onboarding gate on the first render (the proxy provides the path); SectionFrame keeps client-side
    // navigations in line, since layouts don't re-render on soft navigation.
    if (path !== null && !matchesPrefix(path.split('?')[0] ?? path, ONBOARDING_PATH))
      redirect(ONBOARDING_PATH);
    return (
      <ActionToasts>
        <ViewerLocaleProvider timeZone={viewer.timeZone}>
          <SectionFrame barePrefixes={['/teach/onboarding']} redirectTo="/teach/onboarding" shell={null}>
            {children}
          </SectionFrame>
        </ViewerLocaleProvider>
      </ActionToasts>
    );
  }

  const ctx = await getTeacherContext();
  const records = ctx.features.has('recording');
  const [[org], navBadges, recorder] = await Promise.all([
    getDb()
      .select({ logoFileId: organizations.logoFileId })
      .from(organizations)
      .where(eq(organizations.id, ctx.orgId))
      .limit(1),
    // Counts next to nav items ("Messages 11", "Assignments 1 to grade"); each gated on its own feature.
    teacherNavBadges(ctx),
    records ? recorderSeen(viewer.userId) : null,
  ]);
  const cookieStore = await cookies();
  const features = [...ctx.features];
  const workspaces = workspacesOf(viewer).map((w) =>
    w.id === ctx.orgId && org?.logoFileId ? { ...w, logoUrl: `/api/files/${org.logoFileId}` } : w,
  );
  const active = workspaces.find((w) => w.id === ctx.orgId);

  const shell = (
    <AppShell
      variant="teacher"
      nav={withNavBadges(toShellNav(getNav('teacher', ctx.features)), navBadges)}
      user={{ name: viewer.name, email: viewer.email, avatarUrl: viewer.image }}
      workspace={active}
      workspaces={workspaces}
      onWorkspaceSwitch={switchWorkspaceAction}
      workspaceLinks={[
        { id: 'new-institute', label: 'Create an institute', href: '/institute/new', icon: 'Building2' },
        {
          id: 'workspaces',
          label: 'Manage workspaces',
          href: '/teach/settings?section=workspaces',
          icon: 'Settings',
        },
      ]}
      accountItems={[
        { id: 'profile', label: 'Profile', href: '/teach/settings?section=profile', icon: 'User' },
        {
          id: 'features',
          label: 'Features and billing',
          href: '/teach/settings?section=features',
          icon: 'ToggleRight',
        },
        { id: 'settings', label: 'Settings', href: '/teach/settings', icon: 'Settings' },
        ...crossRoleLinks(viewer, 'teacher'),
      ]}
      signOutHref="/sign-out"
      notifications={
        ctx.features.has('notifications') ? (
          <NotificationsSlot userId={viewer.userId} orgId={ctx.orgId} audience="teacher" />
        ) : undefined
      }
      assistant={
        ctx.features.has('assistant') ? (
          <AssistantSlot userId={viewer.userId} orgId={ctx.orgId} audience="teacher" />
        ) : undefined
      }
      sidebarFooter={
        <>
          <AppUpdateCard releases={RELEASES} />
          {records && <GetTools recorderUsed={!!recorder} />}
        </>
      }
      sidebarFooterCollapsed={
        <>
          <AppUpdateCard releases={RELEASES} collapsed />
          {records && <GetTools recorderUsed={!!recorder} collapsed />}
        </>
      }
      defaultSidebarCollapsed={cookieStore.get(SIDEBAR_COOKIE)?.value === 'collapsed'}
    >
      <RouteGuard
        table={routeFeatureTable()}
        features={features}
        available={[...ctx.featureResolution.available]}
        audience="teacher"
      >
        {children}
      </RouteGuard>
    </AppShell>
  );

  return (
    <ActionToasts>
      <ViewerLocaleProvider timeZone={viewer.timeZone}>
        <AppActivity />
        <FeaturesProvider features={features}>
          <SectionFrame barePrefixes={['/teach/onboarding']} redirectTo={null} shell={shell}>
            {children}
          </SectionFrame>
        </FeaturesProvider>
      </ViewerLocaleProvider>
    </ActionToasts>
  );
}
