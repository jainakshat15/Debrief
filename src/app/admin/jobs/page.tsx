import type { Metadata } from 'next';
import { JobsPage } from '@/features/_admin/components/pages/ops-pages';

export const metadata: Metadata = { title: 'Jobs and webhooks' };

export default function AdminJobsRoute({ searchParams }: PageProps<'/admin/jobs'>) {
  return <JobsPage searchParams={searchParams} />;
}
