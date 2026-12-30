import type { Metadata } from 'next';
import { RecorderPage } from '@/features/recording/components/recorder-page';

export const metadata: Metadata = { title: 'Recorder settings' };

export default async function Page({ searchParams }: PageProps<'/teach/recorder'>) {
  const sp = await searchParams;
  return <RecorderPage drive={typeof sp.drive === 'string' ? sp.drive : undefined} />;
}
