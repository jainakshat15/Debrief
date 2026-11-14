import type { Metadata } from 'next';
import { StudentClassesPage } from '@/features/scheduling/components/student-pages';

export const metadata: Metadata = { title: 'Your classes' };

export default function Page() {
  return <StudentClassesPage />;
}
