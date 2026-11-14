import 'server-only';
import { redirect } from 'next/navigation';
import { getOptionalViewer, teachingWorkspaces } from '@/lib/context';
import { loadTeacherAccount } from '../../server/account';

/** Where a signed-in person lands: teachers → /teach (or onboarding), students → /learn, admins → /admin. */
export async function homeFor(): Promise<string> {
  const viewer = await getOptionalViewer();
  if (!viewer) return '/sign-in';
  if (teachingWorkspaces(viewer).length) return '/teach';
  const account = await loadTeacherAccount(viewer.userId);
  if (account.isTeacher) return '/teach/onboarding';
  if (viewer.memberships.some((m) => m.roles.includes('student'))) return '/learn';
  const runs = viewer.memberships.find((m) => m.roles.includes('owner') || m.roles.includes('admin'));
  if (runs) return `/institute/${runs.orgSlug}`;
  if (viewer.isPlatformAdmin) return '/admin';
  return '/learn';
}

export async function ContinueRedirect(): Promise<never> {
  redirect(await homeFor());
}
