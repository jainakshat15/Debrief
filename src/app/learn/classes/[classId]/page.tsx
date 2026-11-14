import type { Metadata } from 'next';
import { StudentClassPage } from '@/features/scheduling/components/student-pages';

export const metadata: Metadata = { title: 'Class' };

export default async function Page({ params, searchParams }: PageProps<'/learn/classes/[classId]'>) {
  const [{ classId }, sp] = await Promise.all([params, searchParams]);
  return <StudentClassPage classId={classId} tab={typeof sp.tab === 'string' ? sp.tab : undefined} />;
}
