import type { Metadata } from 'next';
import { OverviewPage } from '@/features/_admin/components/pages/overview-page';

export const metadata: Metadata = { title: 'Overview' };

// Per-request admin data behind the blocking admin layout (see layout.tsx).
export const instant = false;

export default function AdminOverviewRoute() {
  return <OverviewPage />;
}
