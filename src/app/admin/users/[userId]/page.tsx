import type { Metadata } from 'next';
import { UserDetailPage } from '@/features/_admin/components/pages/users-page';

export const metadata: Metadata = { title: 'Account' };

// Per-request admin data behind the blocking admin layout (see layout.tsx).
export const instant = false;

export default function AdminUserRoute({ params }: PageProps<'/admin/users/[userId]'>) {
  return <UserDetailPage params={params} />;
}
