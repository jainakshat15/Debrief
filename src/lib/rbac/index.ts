import { forbidden } from '@/lib/errors';
import type { MembershipRole } from '@/db/schema/orgs';

/**
 * Workspace roles → permissions. Pure (no I/O); pass a viewer-like object.
 *
 *   owner   — everything in the workspace, incl. deleting it and transferring ownership
 *   admin   — manage members, batches, policies and settings
 *   teacher — teach: classes, batches they lead, content, grading
 *   student — learn
 */
export const WORKSPACE_ACTIONS = [
  'workspace.view',
  'workspace.update',
  'workspace.delete',
  'workspace.transfer',
  'members.view',
  'members.invite',
  'members.remove',
  'features.policy.update',
  'ai.tier.cap',
  'batches.create',
  'batches.manage_any',
  'students.manage',
  'teach',
  'learn',
  'usage.view',
] as const;
export type WorkspaceAction = (typeof WORKSPACE_ACTIONS)[number];

const ADMIN_ACTIONS: readonly WorkspaceAction[] = [
  'workspace.view',
  'workspace.update',
  'members.view',
  'members.invite',
  'members.remove',
  'features.policy.update',
  'ai.tier.cap',
  'batches.create',
  'batches.manage_any',
  'students.manage',
  'usage.view',
];

export const ROLE_PERMISSIONS: Readonly<Record<MembershipRole, readonly WorkspaceAction[]>> = {
  owner: [...ADMIN_ACTIONS, 'workspace.delete', 'workspace.transfer'],
  admin: ADMIN_ACTIONS,
  teacher: ['workspace.view', 'members.view', 'batches.create', 'students.manage', 'teach'],
  student: ['workspace.view', 'learn'],
};

export interface RbacSubject {
  isPlatformAdmin?: boolean;
  memberships: readonly { orgId: string; roles: readonly MembershipRole[] }[];
}

export function rolesIn(subject: RbacSubject, orgId: string): readonly MembershipRole[] {
  return subject.memberships.find((m) => m.orgId === orgId)?.roles ?? [];
}

/** Can `subject` perform `action` in workspace `orgId`? Platform admins can do everything except learn/teach. */
export function can(subject: RbacSubject, action: WorkspaceAction, resource: { orgId: string }): boolean {
  if (subject.isPlatformAdmin && action !== 'teach' && action !== 'learn') return true;
  return rolesIn(subject, resource.orgId).some((r) => ROLE_PERMISSIONS[r].includes(action));
}

export function assertCan(subject: RbacSubject, action: WorkspaceAction, resource: { orgId: string }): void {
  if (!can(subject, action, resource)) throw forbidden();
}

export function hasRole(subject: RbacSubject, orgId: string, ...roles: MembershipRole[]): boolean {
  return rolesIn(subject, orgId).some((r) => roles.includes(r));
}

/** Resource ownership helper: teachers may change their own rows; workspace admins may change any. */
export function canManageOwned(
  subject: RbacSubject & { userId: string },
  row: { orgId: string; ownerId: string },
) {
  return row.ownerId === subject.userId || can(subject, 'batches.manage_any', row);
}
