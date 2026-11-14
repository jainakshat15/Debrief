import type { Metadata } from 'next';
import { InstitutesPage } from '@/features/_admin/components/pages/institutes-page';

export const metadata: Metadata = { title: 'Institutes' };

// Per-request admin data behind the blocking admin layout (see layout.tsx).
export const instant = false;

export default function AdminInstitutesRoute({ searchParams }: PageProps<'/admin/institutes'>) {
  return <InstitutesPage searchParams={searchParams} />;
}
