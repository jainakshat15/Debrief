import type { Metadata } from 'next';
import { UsagePage } from '@/features/_admin/components/pages/usage-page';

export const metadata: Metadata = { title: 'Usage' };

export default function AdminUsageRoute({ searchParams }: PageProps<'/admin/usage'>) {
  return <UsagePage searchParams={searchParams} />;
}
