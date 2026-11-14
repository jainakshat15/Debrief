import type { Metadata } from 'next';
import { TeacherClassesPage } from '@/features/scheduling/components/teacher-pages';

export const metadata: Metadata = { title: 'Classes' };

export default function Page() {
  return <TeacherClassesPage />;
}
