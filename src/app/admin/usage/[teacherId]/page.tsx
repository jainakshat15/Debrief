import type { Metadata } from 'next';
import { TeacherUsagePage } from '@/features/_admin/components/pages/teacher-usage-page';

export const metadata: Metadata = { title: 'Teacher usage' };

export default function AdminTeacherUsageRoute({ params, searchParams }: PageProps<'/admin/usage/[teacherId]'>) {
  return <TeacherUsagePage params={params} searchParams={searchParams} />;
}
