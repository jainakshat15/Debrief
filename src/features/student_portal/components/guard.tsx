import 'server-only';
import type { ReactNode } from 'react';
import NextLink from 'next/link';
import { redirect } from 'next/navigation';
import { connection } from 'next/server';
import { Button, EmptyState, FeatureOffState, Page } from '@/components/ui';
import { isAppError } from '@/lib/errors';
import { FEATURE_CATALOG } from '@/lib/features/catalog';
import { isFeatureKey } from '@/lib/features/keys';

/**
 * Runs a page body and turns expected errors into page states: signed out → sign-in, feature off → "isn't turned
 * on", no access → a friendly empty state. Anything else bubbles to the route's error boundary.
 */
export async function guardPage(
  audience: 'teacher' | 'student',
  returnTo: string,
  body: () => Promise<ReactNode>,
): Promise<ReactNode> {
  await connection(); // per-request: never prerender a signed-in page
  try {
    return await body();
  } catch (error) {
    if (!isAppError(error)) throw error;
    if (error.code === 'UNAUTHENTICATED') redirect(`/sign-in?next=${encodeURIComponent(returnTo)}`);
    if (error.code === 'FEATURE_DISABLED') {
      const key = error.feature && isFeatureKey(error.feature) ? error.feature : null;
      return <FeatureOff audience={audience} feature={key ? FEATURE_CATALOG[key].name : undefined} />;
    }
    if (error.code === 'FORBIDDEN' || error.code === 'NOT_FOUND') {
      return (
        <Page>
          <EmptyState
            title={audience === 'student' ? "You aren't in a batch yet" : 'Nothing to show here'}
            description={
              audience === 'student'
                ? 'Join a batch with the link or code your teacher sent you.'
                : error.message || "You don't have access to this page."
            }
            action={
              audience === 'student' ? (
                <Button asChild variant="primary">
                  <NextLink href="/learn/join">Join a batch</NextLink>
                </Button>
              ) : undefined
            }
          />
        </Page>
      );
    }
    throw error;
  }
}

export function FeatureOff({ audience, feature }: { audience: 'teacher' | 'student'; feature?: string }) {
  return (
    <Page>
      <FeatureOffState
        titleAs="h1"
        feature={feature}
        action={
          audience === 'teacher' ? (
            <Button asChild variant="primary">
              <NextLink href="/teach/settings/features">Open feature settings</NextLink>
            </Button>
          ) : undefined
        }
      />
    </Page>
  );
}
