import type { Metadata } from 'next';
import { UserDetailPage } from '@/features/_admin/components/pages/users-page';

export const metadata: Metadata = { title: 'Account' };

export default function AdminUserRoute({ params }: PageProps<'/admin/users/[userId]'>) {
  return <UserDetailPage params={params} />;
}
