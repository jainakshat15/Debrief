import 'server-only';
import { connection } from 'next/server';
import { eq } from 'drizzle-orm';
import { cookies } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { AppShell, SIDEBAR_COOKIE, type Workspace } from '@/components/shell';
import { organizations } from '@/db/schema';
import { getNav } from '@/features/registry';
import { getInstituteContext, getOptionalViewer, teachingWorkspaces } from '@/lib/context';
import { getDb } from '@/lib/db';
import { isAppError } from '@/lib/errors';
import { ActionToasts } from './action-toasts';
import { toShellNav } from './nav';
import { crossRoleLinks } from './teacher-shell';

/** /institute/[orgSlug] frame for owners and admins (platform admins too). Others get a 404. */
export async function InstituteShell({ slug, children }: { slug: string; children: ReactNode }) {
  // Request-time only: never prerender a session read.
  await connection();
  const viewer = await getOptionalViewer();
  if (!viewer) redirect(`/sign-in?next=${encodeURIComponent(`/institute/${slug}`)}`);
  let ctx;
  try {
    ctx = await getInstituteContext(slug);
  } catch (error) {
    if (isAppError(error) && (error.code === 'NOT_FOUND' || error.code === 'FORBIDDEN')) notFound();
    throw error;
  }
  const [org] = await getDb()
    .select({ logoFileId: organizations.logoFileId })
    .from(organizations)
    .where(eq(organizations.id, ctx.orgId))
    .limit(1);
  const cookieStore = await cookies();
  const runs = viewer.memberships.filter(
    (m) => m.orgType === 'institute' && (m.roles.includes('owner') || m.roles.includes('admin')),
  );
  const workspaceOf = (m: (typeof runs)[number]): Workspace => ({
    id: m.orgSlug,
    name: m.orgName,
    type: 'institute',
    role: m.roles.includes('owner') ? 'owner' : 'admin',
    brandColor: m.brandColor,
  });
  const active: Workspace = {
    id: ctx.org.slug,
    name: ctx.org.name,
    type: 'institute',
    role: ctx.role === 'owner' ? 'owner' : 'admin',
    roleLabel: ctx.role === 'platform_admin' ? 'Platform admin' : undefined,
    brandColor: ctx.org.brandColor,
    logoUrl: org?.logoFileId ? `/api/files/${org.logoFileId}` : null,
  };
  const workspaces = runs.some((m) => m.orgId === ctx.orgId)
    ? runs.map(workspaceOf).map((w) => (w.id === active.id ? active : w))
    : [active];

  return (
    <ActionToasts>
      <AppShell
        variant="institute"
        homeHref={`/institute/${ctx.org.slug}`}
        nav={toShellNav(getNav('institute', new Set()), { '{orgSlug}': ctx.org.slug })}
        user={{ name: viewer.name, email: viewer.email, avatarUrl: viewer.image }}
        workspace={active}
        workspaces={workspaces}
        workspaceLinks={
          workspaces.length > 1
            ? runs.map((m) => ({
                id: m.orgId,
                label: `Open ${m.orgName}`,
                href: `/institute/${m.orgSlug}`,
                icon: 'Building2',
              }))
            : undefined
        }
        accountItems={[
          ...(teachingWorkspaces(viewer).length
            ? [{ id: 'teach', label: 'Back to teaching', href: '/teach', icon: 'GraduationCap' }]
            : []),
          ...crossRoleLinks(viewer, 'teacher').filter((i) => i.id !== `inst-${ctx.orgId}`),
        ]}
        signOutHref="/sign-out"
        defaultSidebarCollapsed={cookieStore.get(SIDEBAR_COOKIE)?.value === 'collapsed'}
      >
        {children}
      </AppShell>
    </ActionToasts>
  );
}
