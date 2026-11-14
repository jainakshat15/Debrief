import type { Metadata } from 'next';
import { JobsPage } from '@/features/_admin/components/pages/ops-pages';

export const metadata: Metadata = { title: 'Jobs and webhooks' };

// Per-request admin data behind the blocking admin layout (see layout.tsx).
export const instant = false;

export default function AdminJobsRoute({ searchParams }: PageProps<'/admin/jobs'>) {
  return <JobsPage searchParams={searchParams} />;
}
