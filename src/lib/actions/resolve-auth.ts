import 'server-only';
import {
  getAdminContext,
  getInstituteContextById,
  getOptionalViewer,
  getStudentContext,
  getTeacherContext,
  getViewer,
  type AdminContext,
  type InstituteContext,
  type StudentContext,
  type TeacherContext,
  type Viewer,
} from '@/lib/context';
import { featureDisabled, validation } from '@/lib/errors';
import { isPlatformEnabled } from '@/lib/features/engine';
import type { FeatureKey } from '@/lib/features/keys';

/** Who may call an entry point. */
export type AuthKind = 'public' | 'user' | 'teacher' | 'student' | 'admin' | 'institute-admin';

export interface PublicAuth {
  kind: 'public';
  viewer: Viewer | null;
}
export interface UserAuth {
  kind: 'user';
  viewer: Viewer;
  userId: string;
}

/** The context type a handler receives for each auth kind. */
export type AuthContextFor<A extends AuthKind> = A extends 'public'
  ? PublicAuth
  : A extends 'user'
    ? UserAuth
    : A extends 'teacher'
      ? TeacherContext
      : A extends 'student'
        ? StudentContext
        : A extends 'admin'
          ? AdminContext
          : A extends 'institute-admin'
            ? InstituteContext
            : never;

/**
 * Resolves the caller for `auth` and enforces `feature`:
 * - teacher: effective for the teacher in the active workspace
 * - student: in the union of their teachers' student-side features (handlers re-check per resource)
 * - user / public / admin / institute-admin: platform switch only
 * `orgId` is required for `institute-admin` (taken from the validated input).
 */
export async function resolveAuth<A extends AuthKind>(
  auth: A,
  feature: FeatureKey | undefined,
  orgId: string | undefined,
): Promise<AuthContextFor<A>> {
  const ctx = await resolveContext(auth, orgId);
  if (feature) {
    if (ctx.kind === 'teacher' || ctx.kind === 'student') {
      if (!ctx.features.has(feature)) throw featureDisabled(feature);
    } else {
      const userId = ctx.kind === 'public' ? (ctx.viewer?.userId ?? null) : ctx.userId;
      const scopedOrg = ctx.kind === 'institute' ? ctx.orgId : null;
      if (!(await isPlatformEnabled(feature, { userId, orgId: scopedOrg }))) throw featureDisabled(feature);
    }
  }
  return ctx as AuthContextFor<A>;
}

async function resolveContext(
  auth: AuthKind,
  orgId: string | undefined,
): Promise<PublicAuth | UserAuth | TeacherContext | StudentContext | AdminContext | InstituteContext> {
  switch (auth) {
    case 'public':
      return { kind: 'public', viewer: await getOptionalViewer() };
    case 'user': {
      const viewer = await getViewer();
      return { kind: 'user', viewer, userId: viewer.userId };
    }
    case 'teacher':
      return getTeacherContext();
    case 'student':
      return getStudentContext();
    case 'admin':
      return getAdminContext();
    case 'institute-admin':
      if (!orgId) throw validation({ orgId: ['Workspace is required'] });
      return getInstituteContextById(orgId);
  }
}

export function userIdOf(ctx: { kind: string; viewer?: Viewer | null; userId?: string }): string | null {
  return ctx.userId ?? ctx.viewer?.userId ?? null;
}

export function orgIdOf(ctx: { orgId?: string }): string | null {
  return ctx.orgId ?? null;
}
