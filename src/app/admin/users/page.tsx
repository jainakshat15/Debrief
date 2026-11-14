import type { Metadata } from 'next';
import { UsersPage } from '@/features/_admin/components/pages/users-page';

export const metadata: Metadata = { title: 'Users' };

// Per-request admin data behind the blocking admin layout (see layout.tsx).
export const instant = false;

export default function AdminUsersRoute({ searchParams }: PageProps<'/admin/users'>) {
  return <UsersPage searchParams={searchParams} />;
}
