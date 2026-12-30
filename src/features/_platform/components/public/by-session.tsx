import 'server-only';
import { connection } from 'next/server';
import { Suspense, type ReactNode } from 'react';
import { Skeleton } from '@/components/ui';
import { getOptionalViewer } from '@/lib/context';

interface BySessionProps {
  signedIn: ReactNode;
  signedOut: ReactNode;
  /** What shows until we know. Never one of the two answers: that would look wrong for a moment. */
  fallback: ReactNode;
}

/** One thing for people who are signed in and another for visitors, on pages that are otherwise static. */
export function BySession(props: BySessionProps) {
  return (
    <Suspense fallback={props.fallback}>
      <Resolved {...props} />
    </Suspense>
  );
}

async function Resolved({ signedIn, signedOut }: BySessionProps) {
  // Request-time only: never prerender a session read.
  await connection();
  return (await getOptionalViewer()) ? signedIn : signedOut;
}

/** Placeholder with the size of a button. */
export function ButtonSkeleton({ size = 'md', className = 'w-28' }: { size?: 'sm' | 'md' | 'lg'; className?: string }) {
  const height = { sm: 'h-(--control-h-sm)', md: 'h-(--control-h)', lg: 'h-(--control-h-lg)' }[size];
  return <Skeleton className={`rounded-sm ${height} ${className}`} />;
}
