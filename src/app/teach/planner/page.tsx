import type { Metadata } from 'next';
import { PlannerPage } from '@/features/planner/components/planner-page';

export const metadata: Metadata = { title: 'Plan classes' };

export default async function Page({ searchParams }: PageProps<'/teach/planner'>) {
  const sp = await searchParams;
  return <PlannerPage planId={typeof sp.plan === 'string' ? sp.plan : undefined} isNew={sp.new === '1'} />;
}
