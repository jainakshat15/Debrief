import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Container, SkeletonCard } from '@/components/ui';
import { FeatureList } from '@/features/_platform/components/public/feature-list';

export const metadata: Metadata = { title: 'Features' };

export default function FeaturesPage() {
  return (
    <Container className="grid gap-8 py-14 max-sm:py-8">
      <div className="grid gap-2 text-center">
        <p className="eyebrow">Features</p>
        <h1 className="text-h1">Everything you need to run your classes</h1>
        <p className="mx-auto max-w-[60ch] text-ink-2">
          Turn features on or off any time. Your students get the student side of what you choose.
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
        <FeatureList />
      </Suspense>
    </Container>
  );
}
