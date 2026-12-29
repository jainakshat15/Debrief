import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Container, SkeletonCard } from '@/components/ui';
import { PricingList } from '@/features/_platform/components/public/pricing-list';

export const metadata: Metadata = { title: 'Pricing' };

export default function PricingPage() {
  return (
    <Container className="grid gap-8 py-14 max-sm:py-8">
      <div className="grid gap-2 text-center">
        <p className="eyebrow">Pricing</p>
        <h1 className="text-h1">Start free. Pay only for AI</h1>
        <p className="mx-auto max-w-[60ch] text-ink-2">
          Classes, recording, attendance, quizzes and more are free. AI features have a monthly price. Turn
          features on or off any time; your students get the student side of what you choose.
        </p>
      </div>
      <Suspense
        fallback={
          <div className="grid gap-4 md:grid-cols-2">
            <SkeletonCard />
            <SkeletonCard />
          </div>
        }
      >
        <PricingList />
      </Suspense>
    </Container>
  );
}
