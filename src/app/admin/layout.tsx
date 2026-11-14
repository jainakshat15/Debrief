import { Suspense } from 'react';
import type { Metadata } from 'next';
import { SkeletonPage } from '@/components/ui/skeleton';
import { AdminShell } from '@/features/_admin/components/admin-shell';

export const metadata: Metadata = {
  title: { default: 'Admin', template: '%s · Admin · Debrief' },
  robots: { index: false, follow: false },
};

export default function AdminLayout({ children }: LayoutProps<'/admin'>) {
  return (
    <Suspense fallback={<SkeletonPage className="p-6" label="Loading the admin console" />}>
      <AdminShell>{children}</AdminShell>
    </Suspense>
  );
}
