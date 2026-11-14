import type { Metadata } from 'next';
import { InstitutesPage } from '@/features/_admin/components/pages/institutes-page';

export const metadata: Metadata = { title: 'Institutes' };

export default function AdminInstitutesRoute({ searchParams }: PageProps<'/admin/institutes'>) {
  return <InstitutesPage searchParams={searchParams} />;
}
