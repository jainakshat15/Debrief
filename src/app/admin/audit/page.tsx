import type { Metadata } from 'next';
import { AuditPage } from '@/features/_admin/components/pages/ops-pages';

export const metadata: Metadata = { title: 'Audit log' };

export default function AdminAuditRoute({ searchParams }: PageProps<'/admin/audit'>) {
  return <AuditPage searchParams={searchParams} />;
}
