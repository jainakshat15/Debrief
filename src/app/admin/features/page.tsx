import type { Metadata } from 'next';
import { FeaturesPage } from '@/features/_admin/components/pages/features-page';

export const metadata: Metadata = { title: 'Features' };

// Per-request admin data behind the blocking admin layout (see layout.tsx).
export const instant = false;

export default function AdminFeaturesRoute() {
  return <FeaturesPage />;
}
