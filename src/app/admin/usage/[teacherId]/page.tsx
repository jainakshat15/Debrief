import type { Metadata } from 'next';
import { TeacherUsagePage } from '@/features/_admin/components/pages/teacher-usage-page';

export const metadata: Metadata = { title: 'Teacher usage' };

// Per-request admin data behind the blocking admin layout (see layout.tsx).
export const instant = false;

export default function AdminTeacherUsageRoute({
  params,
  searchParams,
}: PageProps<'/admin/usage/[teacherId]'>) {
  return <TeacherUsagePage params={params} searchParams={searchParams} />;
}
