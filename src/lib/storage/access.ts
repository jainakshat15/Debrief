import 'server-only';
import type { Viewer } from '@/lib/context';
import { forbidden, notFound } from '@/lib/errors';
import type { FileAccessRequest } from '@/lib/features/types';
import { can } from '@/lib/rbac';
import type { FileRow } from './files';

/**
 * Read access to a stored file:
 * 1. the uploader;
 * 2. owners/admins of the file's workspace (and platform admins);
 * 3. whoever the owning feature module allows (`manifest.fileAccess`), e.g. students a file was shared with.
 * Anything else is NOT_FOUND so file ids don't leak.
 */
export async function assertCanReadFile(
  viewer: Viewer,
  file: FileRow,
  moduleCheck: (req: FileAccessRequest) => Promise<boolean>,
): Promise<void> {
  if (file.status === 'deleted') throw notFound('File');
  if (file.ownerId === viewer.userId) return;
  if (file.orgId && can(viewer, 'members.remove', { orgId: file.orgId })) return;
  if (!file.orgId && viewer.isPlatformAdmin) return;
  const allowed = await moduleCheck({
    file: {
      id: file.id,
      orgId: file.orgId,
      ownerId: file.ownerId,
      purpose: file.purpose,
      feature: file.feature,
    },
    viewer: { userId: viewer.userId, isPlatformAdmin: viewer.isPlatformAdmin },
  });
  if (!allowed) throw notFound('File');
}

/** Changing/deleting a file: the uploader or a workspace owner/admin. */
export function assertCanManageFile(viewer: Viewer, file: FileRow): void {
  if (file.status === 'deleted') throw notFound('File');
  if (file.ownerId === viewer.userId) return;
  if (file.orgId && can(viewer, 'members.remove', { orgId: file.orgId })) return;
  if (file.orgId && viewer.memberships.some((m) => m.orgId === file.orgId)) throw forbidden();
  throw notFound('File');
}

/** Uploading into a workspace requires membership; logos require admin rights. */
export function assertCanUploadTo(viewer: Viewer, orgId: string | null, purpose: FileRow['purpose']): void {
  if (purpose === 'avatar') return;
  if (!orgId) {
    if (viewer.isPlatformAdmin) return;
    throw forbidden('Choose a workspace for this file.');
  }
  if (purpose === 'logo') {
    if (!can(viewer, 'workspace.update', { orgId })) throw forbidden();
    return;
  }
  if (!viewer.memberships.some((m) => m.orgId === orgId) && !viewer.isPlatformAdmin) throw forbidden();
}
