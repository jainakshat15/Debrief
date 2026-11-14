import 'server-only';
import NextLink from 'next/link';
import { redirect } from 'next/navigation';
import { connection } from 'next/server';
import { Button, FeatureOffState, Page } from '@/components/ui';
import { getTeacherContext, type TeacherContext } from '@/lib/context';
import { isAppError } from '@/lib/errors';
import { FEATURE_CATALOG } from '@/lib/features/catalog';
import type { FeatureKey } from '@/lib/features/keys';

/** Teacher context for a page; signed-out visitors go to sign-in and come back. */
export async function teacherPageContext(next: string): Promise<TeacherContext> {
  // Per-request page: never prerender (the session and env are only known at request time).
  await connection();
  try {
    return await getTeacherContext();
  } catch (error) {
    if (isAppError(error) && error.code === 'UNAUTHENTICATED')
      redirect(`/sign-in?next=${encodeURIComponent(next)}`);
    throw error;
  }
}

export function FeatureOffPage({ feature }: { feature: FeatureKey }) {
  return (
    <Page>
      <FeatureOffState
        titleAs="h1"
        feature={FEATURE_CATALOG[feature].name}
        action={
          <Button asChild variant="primary">
            <NextLink href="/teach/settings?section=features">Open feature settings</NextLink>
          </Button>
        }
      />
    </Page>
  );
}
