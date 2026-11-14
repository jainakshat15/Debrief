import type { Metadata } from 'next';
import { SyllabusPage } from '@/features/syllabus/components/syllabus-page';

export const metadata: Metadata = { title: 'Syllabus' };

export default async function Page({ searchParams }: PageProps<'/teach/syllabus'>) {
  const sp = await searchParams;
  return <SyllabusPage subjectId={typeof sp.subject === 'string' ? sp.subject : undefined} />;
}
