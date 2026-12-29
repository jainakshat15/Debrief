import type { Metadata } from 'next';
import { Landing } from '@/features/_platform/components/public/landing';

export const metadata: Metadata = {
  title: { absolute: 'Debrief — record classes, share notes and work, help every student keep up' },
};

export default function HomePage() {
  return <Landing />;
}
