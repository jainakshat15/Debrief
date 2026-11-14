import type { Metadata } from 'next';
import NextLink from 'next/link';
import { SearchX } from 'lucide-react';
import { BrandLogo } from '@/components/shell';
import { Button, EmptyState } from '@/components/ui';

export const metadata: Metadata = { title: 'Page not found' };

export default function NotFound() {
  return (
    <main id="main" className="grid min-h-dvh place-items-center bg-bg px-4 py-10">
      <div className="grid w-full max-w-md justify-items-center gap-6">
        <NextLink href="/" aria-label="Debrief home" className="rounded-sm focus-visible:focus-ring">
          <BrandLogo className="text-[1.35rem]" />
        </NextLink>
        <EmptyState
          titleAs="h2"
          icon={<SearchX />}
          title="We couldn’t find that page"
          description="The link may be old, or the page was moved or deleted. If someone shared it with you, ask them for a new link."
          action={
            <Button asChild variant="primary">
              <NextLink href="/continue">Go to my home</NextLink>
            </Button>
          }
          secondaryAction={
            <Button asChild variant="ghost">
              <NextLink href="/">Debrief home page</NextLink>
            </Button>
          }
        />
        <h1 className="sr-only">Page not found</h1>
      </div>
    </main>
  );
}
