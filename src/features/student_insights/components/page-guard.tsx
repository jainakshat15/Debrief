import 'server-only';
import { connection } from 'next/server';
import { notFound, redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { Button, EmptyState, FeatureOffState, Link, Page } from '@/components/ui';
import { getTeacherContext, type TeacherContext } from '@/lib/context';
import { isAppError } from '@/lib/errors';
import { isEnabled } from '@/lib/features';

/**
 * Page guard for `student_insights` routes (teacher only): resolves the context, renders the "isn't turned on"
 * state when the feature is off, sends signed-out people to sign-in and turns NOT_FOUND into the 404 page.
 * Use inside a <Suspense> boundary.
 */
function FeatureOff() {
  return (
    <Page>
      <FeatureOffState
        feature="Student profiles and insights"
        action={
          <Button asChild variant="primary">
            <Link href="/teach/settings?section=features" variant="plain">
              Open feature settings
            </Link>
          </Button>
        }
      />
    </Page>
  );
}

function handle(error: unknown, path: string): ReactNode {
  if (!isAppError(error)) throw error;
  switch (error.code) {
    case 'UNAUTHENTICATED':
      redirect(`/sign-in?next=${encodeURIComponent(path)}`);
    // falls through (redirect throws)
    case 'NOT_FOUND':
      notFound();
    // falls through (notFound throws)
    case 'FEATURE_DISABLED':
      return <FeatureOff />;
    case 'FORBIDDEN':
      return (
        <Page>
          <EmptyState
            title="You don’t teach in this workspace"
            description="Switch to a workspace where you teach, or set up your own."
            action={
              <Button asChild variant="primary">
                <Link href="/" variant="plain">
                  Go home
                </Link>
              </Button>
            }
          />
        </Page>
      );
    default:
      throw error;
  }
}

export async function insightsPage(path: string, render: (ctx: TeacherContext) => Promise<ReactNode>) {
  let ctx: TeacherContext;
  try {
    // Request-time only: never touch the session while prerendering.
    await connection();
    ctx = await getTeacherContext();
  } catch (error) {
    return handle(error, path);
  }
  if (!isEnabled(ctx, 'student_insights')) return <FeatureOff />;
  try {
    return await render(ctx);
  } catch (error) {
    return handle(error, path);
  }
}
