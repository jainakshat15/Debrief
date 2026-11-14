import type { Metadata } from 'next';
import { InstituteDetailPage } from '@/features/_admin/components/pages/institutes-page';

export const metadata: Metadata = { title: 'Institute' };

// Per-request admin data behind the blocking admin layout (see layout.tsx).
export const instant = false;

export default function AdminInstituteRoute({ params }: PageProps<'/admin/institutes/[orgId]'>) {
  return <InstituteDetailPage params={params} />;
}
