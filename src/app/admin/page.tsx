import type { Metadata } from 'next';
import { OverviewPage } from '@/features/_admin/components/pages/overview-page';

export const metadata: Metadata = { title: 'Overview' };

export default function AdminOverviewRoute() {
  return <OverviewPage />;
}
