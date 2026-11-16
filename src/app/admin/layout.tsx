import type { Metadata } from 'next';
import { AdminShell } from '@/features/_admin/components/admin-shell';

export const metadata: Metadata = {
  title: { default: 'Admin', template: '%s · Admin · Debrief' },
  robots: { index: false, follow: false },
};

/**
 * The console resolves the admin in the layout: signed-out visitors are redirected to sign in and non-admins get the
 * not-found page (noindex; the status stays 200 because the static shell has already streamed). The layout blocks,
 * which is fine for a per-request console; pages below still stream behind `loading.tsx`.
 */
export const instant = false;

export default function AdminLayout({ children }: LayoutProps<'/admin'>) {
  return <AdminShell>{children}</AdminShell>;
}
