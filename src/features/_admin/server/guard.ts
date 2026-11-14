import 'server-only';
import { notFound, redirect } from 'next/navigation';
import { getAdminContext, type AdminContext } from '@/lib/context';
import { isAppError } from '@/lib/errors';

/**
 * For admin pages and layouts: the admin context, or the right navigation. Signed-out visitors go to sign-in;
 * signed-in non-admins get a plain 404 so the console's existence isn't revealed.
 */
export async function requireAdminPage(next = '/admin'): Promise<AdminContext> {
  try {
    return await getAdminContext();
  } catch (error) {
    if (isAppError(error) && error.code === 'UNAUTHENTICATED') {
      redirect(`/sign-in?next=${encodeURIComponent(next)}`);
    }
    if (isAppError(error) && (error.code === 'NOT_FOUND' || error.code === 'FORBIDDEN')) notFound();
    throw error;
  }
}
