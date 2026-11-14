import 'server-only';
import { connection } from 'next/server';
import { inArray } from 'drizzle-orm';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { AppShell, SIDEBAR_COOKIE, type NavGroup } from '@/components/shell';
import { ViewerLocaleProvider } from '@/components/ui';
import { users } from '@/db/schema';
import { getNav } from '@/features/registry';
import { getOptionalViewer, getStudentContext, type StudentContext } from '@/lib/context';
import { getDb } from '@/lib/db';
import { isAppError } from '@/lib/errors';
import { FeaturesProvider } from '@/lib/features/client';
import { signInUrlFor } from '@/lib/request-path';
import { getRequestUrlPath } from '@/lib/routes';
import { routeFeatureTable } from '../route-features';
import { ActionToasts } from './action-toasts';
import { LearnGate } from './learn-gate';
import { toShellNav } from './nav';
import { RouteGuard } from './route-guard';
import { AssistantSlot, NotificationsSlot } from './slots';
import { crossRoleLinks } from './teacher-shell';

const JOIN_NAV: NavGroup = {
  id: 'join',
  items: [{ id: '_platform.join', label: 'Join a batch', href: '/learn/join', icon: 'UsersRound' }],
};

async function loadStudent(): Promise<StudentContext | null> {
  try {
    return await getStudentContext();
  } catch (error) {
    if (isAppError(error) && error.code === 'FORBIDDEN') return null;
    throw error;
  }
}

/**
 * The /learn frame. Nav comes from the registry filtered by the union of the student's teachers' student-side
 * features. Students without a batch, or whose teachers all deliver by email only, get an explanation instead of
 * empty pages (settings and join always work).
 */
export async function StudentShell({ children }: { children: ReactNode }) {
  // Request-time only: never prerender a session read.
  await connection();
  const viewer = await getOptionalViewer();
  if (!viewer) redirect(signInUrlFor((await getRequestUrlPath()) ?? '/learn'));
  const ctx = await loadStudent();
  const cookieStore = await cookies();

  const features = ctx ? [...ctx.features] : [];
  const state: 'ok' | 'no-roster' | 'portal-off' = !ctx ? 'no-roster' : ctx.portal ? 'ok' : 'portal-off';
  const teacherNames =
    ctx && state === 'portal-off' && ctx.teachers.length
      ? (
          await getDb()
            .select({ name: users.name })
            .from(users)
            .where(inArray(users.id, [...new Set(ctx.teachers.map((t) => t.teacherId))]))
        ).map((u) => u.name)
      : [];

  const featureNav =
    state === 'ok' && ctx
      ? toShellNav(getNav('student', ctx.features))
      : toShellNav(getNav('student', new Set()));
  const nav = [...featureNav, JOIN_NAV];
  const workspaceNames = ctx ? [...new Set(ctx.rosters.map((r) => r.orgName))] : [];

  return (
    <ActionToasts>
      <ViewerLocaleProvider timeZone={viewer.timeZone}>
        <FeaturesProvider features={features}>
          <AppShell
            variant="student"
            nav={nav}
            user={{ name: viewer.name, email: viewer.email, avatarUrl: viewer.image }}
            workspace={
              workspaceNames.length
                ? {
                    id: 'student',
                    name:
                      workspaceNames.length === 1
                        ? (workspaceNames[0] ?? '')
                        : `${workspaceNames.length} workspaces`,
                    type: 'institute',
                    role: 'student',
                    subtitle: 'Student portal',
                  }
                : undefined
            }
            accountItems={[
              { id: 'settings', label: 'Account settings', href: '/learn/settings', icon: 'Settings' },
              ...crossRoleLinks(viewer, 'student'),
            ]}
            signOutHref="/sign-out"
            notifications={
              state === 'ok' && ctx?.features.has('notifications') ? (
                <NotificationsSlot userId={viewer.userId} orgId={null} audience="student" />
              ) : undefined
            }
            assistant={
              state === 'ok' && ctx?.features.has('assistant') ? (
                <AssistantSlot userId={viewer.userId} orgId={null} audience="student" />
              ) : undefined
            }
            defaultSidebarCollapsed={cookieStore.get(SIDEBAR_COOKIE)?.value === 'collapsed'}
          >
            <LearnGate state={state} teacherNames={teacherNames}>
              <RouteGuard table={routeFeatureTable()} features={features} audience="student">
                {children}
              </RouteGuard>
            </LearnGate>
          </AppShell>
        </FeaturesProvider>
      </ViewerLocaleProvider>
    </ActionToasts>
  );
}
