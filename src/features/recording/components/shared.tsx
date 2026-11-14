import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { Button, FeatureOffState, Link } from '@/components/ui';
import { isAppError } from '@/lib/errors';

/** Server-safe helpers shared by the recording family's tabs and pages. */

export const PLATFORM_LABEL: Record<string, string> = {
  google_meet: 'Google Meet',
  zoom: 'Zoom',
  teams: 'Microsoft Teams',
  webex: 'Webex',
  other: 'the meeting',
};

export function platformLabel(p: string | null | undefined): string | null {
  return p ? (PLATFORM_LABEL[p] ?? null) : null;
}

/** "This feature isn't turned on" with a link to feature settings for teachers. */
export function FeatureOff({ feature, audience }: { feature: string; audience: 'teacher' | 'student' }) {
  return (
    <FeatureOffState
      feature={feature}
      action={
        audience === 'teacher' ? (
          <Button asChild variant="secondary">
            <Link href="/teach/settings/features" variant="plain">
              Open feature settings
            </Link>
          </Button>
        ) : undefined
      }
    />
  );
}

/** Maps a thrown AppError to the right empty/off state for a tab. Re-throws anything unexpected. */
export function tabErrorState(error: unknown, feature: string, audience: 'teacher' | 'student') {
  if (isAppError(error)) {
    if (error.code === 'FEATURE_DISABLED') return <FeatureOff feature={feature} audience={audience} />;
    if (error.code === 'NOT_FOUND' || error.code === 'FORBIDDEN') {
      return <p className="py-8 text-center text-small text-ink-3">This class isn&apos;t available.</p>;
    }
  }
  throw error;
}

/** Runs a page loader; signed-out viewers go to sign-in, other errors re-throw to the error boundary. */
export async function withSignIn(path: string, render: () => Promise<ReactNode>): Promise<ReactNode> {
  let result: { node: ReactNode } | { unauthenticated: true };
  try {
    result = { node: await render() };
  } catch (error) {
    if (isAppError(error) && error.code === 'UNAUTHENTICATED') result = { unauthenticated: true };
    else throw error;
  }
  if ('unauthenticated' in result) redirect(`/sign-in?next=${encodeURIComponent(path)}`);
  return result.node;
}
