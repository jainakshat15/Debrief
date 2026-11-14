import type { Metadata } from 'next';
import { StudentCalendarPage } from '@/features/scheduling/components/calendar-pages';

export const metadata: Metadata = { title: 'Calendar' };

export default async function Page({ searchParams }: PageProps<'/learn/calendar'>) {
  const sp = await searchParams;
  return <StudentCalendarPage d={typeof sp.d === 'string' ? sp.d : undefined} />;
}
