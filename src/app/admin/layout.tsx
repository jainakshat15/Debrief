import type { Metadata } from 'next';
import { AdminShell } from '@/features/_admin/components/admin-shell';

export const metadata: Metadata = {
  title: { default: 'Admin', template: '%s · Admin · Debrief' },
  robots: { index: false, follow: false },
};

/**
 * The console resolves the admin before anything streams, so signed-out visitors get a real redirect and non-admins
 * a real 404 (not a 200 with a not-found body). That makes the layout blocking, which is fine for a console that is
 * per-request anyway; pages below still stream behind `loading.tsx`.
 */
export const instant = false;

export default function AdminLayout({ children }: LayoutProps<'/admin'>) {
  return <AdminShell>{children}</AdminShell>;
}
