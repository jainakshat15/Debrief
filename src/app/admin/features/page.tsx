import type { Metadata } from 'next';
import { FeaturesPage } from '@/features/_admin/components/pages/features-page';

export const metadata: Metadata = { title: 'Features' };

export default function AdminFeaturesRoute() {
  return <FeaturesPage />;
}
