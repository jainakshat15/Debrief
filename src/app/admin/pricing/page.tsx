import type { Metadata } from 'next';
import { PricingPage } from '@/features/_admin/components/pages/pricing-page';

export const metadata: Metadata = { title: 'Pricing' };

// Per-request admin data behind the blocking admin layout (see layout.tsx).
export const instant = false;

export default function AdminPricingRoute({ searchParams }: PageProps<'/admin/pricing'>) {
  return <PricingPage searchParams={searchParams} />;
}
