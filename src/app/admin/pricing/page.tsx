import type { Metadata } from 'next';
import { PricingPage } from '@/features/_admin/components/pages/pricing-page';

export const metadata: Metadata = { title: 'Pricing' };

export default function AdminPricingRoute({ searchParams }: PageProps<'/admin/pricing'>) {
  return <PricingPage searchParams={searchParams} />;
}
