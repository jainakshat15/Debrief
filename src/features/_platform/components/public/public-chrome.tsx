import 'server-only';
import { connection } from 'next/server';
import NextLink from 'next/link';
import { Suspense, type ReactNode } from 'react';
import { BrandLogo } from '@/components/shell';
import { Button, Container, Link, ThemeSwitch } from '@/components/ui';
import { getOptionalViewer } from '@/lib/context';

async function HeaderAuth() {
  // Request-time only: never prerender a session read.
  await connection();
  const viewer = await getOptionalViewer();
  if (viewer) {
    return (
      <Button asChild variant="primary" size="sm">
        <NextLink href="/continue">Open Debrief</NextLink>
      </Button>
    );
  }
  return <SignedOutButtons />;
}

function SignedOutButtons() {
  return (
    <>
      <Button asChild variant="ghost" size="sm">
        <NextLink href="/sign-in">Sign in</NextLink>
      </Button>
      <Button asChild variant="primary" size="sm">
        <NextLink href="/sign-up">Get started</NextLink>
      </Button>
    </>
  );
}

/** Header and footer of the public pages (landing, features, privacy). */
export function PublicChrome({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-bg">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-(--z-toast) focus:rounded-sm focus:bg-surface focus:p-2"
      >
        Skip to content
      </a>
      <header className="sticky top-0 z-(--z-sticky) border-b border-line bg-surface/90 backdrop-blur">
        <Container className="flex h-14 items-center gap-3">
          <NextLink href="/" className="rounded-sm focus-visible:focus-ring" aria-label="Debrief home">
            <BrandLogo />
          </NextLink>
          <nav aria-label="Main" className="ml-4 flex items-center gap-4 text-small max-sm:hidden">
            <Link href="/features" variant="muted">
              Features
            </Link>
            <Link href="/#students" variant="muted">
              For students
            </Link>
            <Link href="/download" variant="muted">
              Download
            </Link>
          </nav>
          <span className="grow" />
          <ThemeSwitch variant="toggle" />
          <div className="flex items-center gap-2">
            <Suspense fallback={<SignedOutButtons />}>
              <HeaderAuth />
            </Suspense>
          </div>
        </Container>
      </header>
      <main id="main" className="flex-1">
        {children}
      </main>
      <footer className="border-t border-line bg-surface py-8">
        <Container className="flex flex-wrap items-center justify-between gap-4 text-small text-ink-3">
          <BrandLogo />
          <nav aria-label="Footer" className="flex flex-wrap gap-4">
            <Link href="/features" variant="muted">
              Features
            </Link>
            <Link href="/download" variant="muted">
              Download the app
            </Link>
            <Link href="/sign-in" variant="muted">
              Sign in
            </Link>
            <Link href="/sign-up?role=student" variant="muted">
              Join as a student
            </Link>
            <Link href="/privacy" variant="muted">
              Privacy
            </Link>
          </nav>
          <p>Made for teachers in India and everywhere.</p>
        </Container>
      </footer>
    </div>
  );
}
