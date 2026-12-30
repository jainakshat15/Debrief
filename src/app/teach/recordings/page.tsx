import type { Metadata } from 'next';
import { RecordingsPage } from '@/features/recording/components/recordings-page';

export const metadata: Metadata = { title: 'Recordings' };

export default async function Page({ searchParams }: PageProps<'/teach/recordings'>) {
  const { page } = await searchParams;
  return <RecordingsPage page={typeof page === 'string' ? Number(page) : 1} />;
}
