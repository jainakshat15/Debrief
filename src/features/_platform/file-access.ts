import 'server-only';
import { and, eq } from 'drizzle-orm';
import { memberships } from '@/db/schema';
import { getDb } from '@/lib/db';
import type { FileAccessRequest } from '@/lib/features/types';

/** Institute logos (`files.feature = '_platform'`, purpose `logo`) are readable by every member of the institute. */
export async function canReadFile(req: FileAccessRequest): Promise<boolean> {
  if (req.file.purpose !== 'logo' || !req.file.orgId) return false;
  if (req.viewer.isPlatformAdmin) return true;
  const [row] = await getDb()
    .select({ id: memberships.id })
    .from(memberships)
    .where(
      and(
        eq(memberships.orgId, req.file.orgId),
        eq(memberships.userId, req.viewer.userId),
        eq(memberships.status, 'active'),
      ),
    )
    .limit(1);
  return Boolean(row);
}
