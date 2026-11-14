import type { Metadata } from 'next';
import { TeacherCalendarPage } from '@/features/scheduling/components/calendar-pages';

export const metadata: Metadata = { title: 'Calendar' };

export default async function Page({ searchParams }: PageProps<'/teach/calendar'>) {
  const sp = await searchParams;
  return <TeacherCalendarPage d={typeof sp.d === 'string' ? sp.d : undefined} />;
}
