import type { Metadata } from 'next';
import { InstituteDetailPage } from '@/features/_admin/components/pages/institutes-page';

export const metadata: Metadata = { title: 'Institute' };

export default function AdminInstituteRoute({ params }: PageProps<'/admin/institutes/[orgId]'>) {
  return <InstituteDetailPage params={params} />;
}
