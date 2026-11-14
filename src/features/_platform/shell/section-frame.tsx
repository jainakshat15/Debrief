'use client';

import { useEffect, type ReactNode } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { SkeletonPage } from '@/components/ui';

export interface SectionFrameProps {
  /** Paths that render without the app shell (e.g. /teach/onboarding). */
  barePrefixes: readonly string[];
  /** When set, every other path is replaced by this route (e.g. not onboarded → /teach/onboarding). */
  redirectTo: string | null;
  /** The shell with the page inside (rendered on the server). */
  shell: ReactNode;
  /** The page alone. */
  children: ReactNode;
}

function matches(pathname: string, prefix: string) {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

/**
 * Layouts don't know the current path, so this small client frame picks between the bare page (onboarding,
 * join), a redirect (not set up yet) and the full shell.
 */
export function SectionFrame({ barePrefixes, redirectTo, shell, children }: SectionFrameProps) {
  const pathname = usePathname() ?? '';
  const router = useRouter();
  const bare = barePrefixes.some((p) => matches(pathname, p));
  const mustRedirect = !bare && redirectTo !== null && !matches(pathname, redirectTo);
  useEffect(() => {
    if (mustRedirect && redirectTo) router.replace(redirectTo);
  }, [mustRedirect, redirectTo, router]);
  if (bare) return <>{children}</>;
  if (mustRedirect) {
    return (
      <div className="mx-auto w-full max-w-(--page-max) px-(--gutter) py-8">
        <SkeletonPage />
      </div>
    );
  }
  return <>{shell}</>;
}
