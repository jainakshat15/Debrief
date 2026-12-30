import type { Metadata } from 'next';
import { DesktopPage } from '@/features/recording/components/desktop-page';

export const metadata: Metadata = { title: 'Desktop app' };

export default function Page() {
  return <DesktopPage />;
}
