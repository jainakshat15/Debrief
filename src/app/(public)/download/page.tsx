import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Card, CardBody, CardHeader, Container, SkeletonCard } from '@/components/ui';
import { DownloadPanel } from '@/features/_platform/components/public/download-page';
import { CHANGELOG } from '@/lib/desktop/releases';

export const metadata: Metadata = {
  title: 'Download for Windows, Mac and Linux',
  description: 'Debrief on your computer, with class transcripts made right there for free.',
};

export default function DownloadPage() {
  const newest = CHANGELOG[0];
  return (
    <Container className="grid gap-8 py-14 max-sm:py-8">
      <div className="grid gap-2 text-center">
        <p className="eyebrow">Desktop app</p>
        <h1 className="text-h1">Debrief on your computer</h1>
        <p className="mx-auto max-w-[60ch] text-ink-2">
          Everything on this website, plus transcripts of your classes made on your own computer. Free, and small enough
          for older laptops.
        </p>
      </div>
      <Suspense fallback={<SkeletonCard />}>
        <DownloadPanel />
      </Suspense>
      {newest && (
        <Card className="mx-auto w-full max-w-[760px]">
          <CardHeader titleAs="h2" title={`New in version ${newest.version}`} />
          <CardBody>
            <ul className="grid list-disc gap-1.5 pl-5 text-ink-2">
              {newest.changes.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          </CardBody>
        </Card>
      )}
    </Container>
  );
}
