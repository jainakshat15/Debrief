import type { Metadata } from 'next';
import { UsagePage } from '@/features/_admin/components/pages/usage-page';

export const metadata: Metadata = { title: 'Usage' };

// Per-request admin data behind the blocking admin layout (see layout.tsx).
export const instant = false;

export default function AdminUsageRoute({ searchParams }: PageProps<'/admin/usage'>) {
  return <UsagePage searchParams={searchParams} />;
}
