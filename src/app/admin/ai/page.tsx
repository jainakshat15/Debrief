import type { Metadata } from 'next';
import { AiPage } from '@/features/_admin/components/pages/ai-page';

export const metadata: Metadata = { title: 'AI models' };

// Per-request admin data behind the blocking admin layout (see layout.tsx).
export const instant = false;

export default function AdminAiRoute() {
  return <AiPage />;
}
