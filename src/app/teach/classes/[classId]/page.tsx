import type { Metadata } from 'next';
import { TeacherClassPage } from '@/features/scheduling/components/teacher-pages';

export const metadata: Metadata = { title: 'Class' };

export default async function Page({ params, searchParams }: PageProps<'/teach/classes/[classId]'>) {
  const [{ classId }, sp] = await Promise.all([params, searchParams]);
  return <TeacherClassPage classId={classId} tab={typeof sp.tab === 'string' ? sp.tab : undefined} />;
}
