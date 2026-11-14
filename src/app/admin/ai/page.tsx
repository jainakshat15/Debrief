import type { Metadata } from 'next';
import { AiPage } from '@/features/_admin/components/pages/ai-page';

export const metadata: Metadata = { title: 'AI models' };

export default function AdminAiRoute() {
  return <AiPage />;
}
