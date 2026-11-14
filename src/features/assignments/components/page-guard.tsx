import 'server-only';
import { connection } from 'next/server';
import { notFound, redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { Button, EmptyState, FeatureOffState, Page } from '@/components/ui';
import { getStudentContext, getTeacherContext, type StudentContext, type TeacherContext } from '@/lib/context';
import { isAppError } from '@/lib/errors';
import { isEnabled } from '@/lib/features';
import { Link } from '@/components/ui/link';

/**
 * Page guards for `assignments` routes: resolve the context, render the "isn't turned on" state when the feature is
 * off, send signed-out people to sign-in, and turn NOT_FOUND into the 404 page. Use inside a <Suspense> boundary.
 */
function handle(error: unknown, path: string, audience: 'teacher' | 'student'): ReactNode {
  if (!isAppError(error)) throw error;
  switch (error.code) {
    case 'UNAUTHENTICATED':
      redirect(`/sign-in?next=${encodeURIComponent(path)}`);
    // falls through (redirect throws)
    case 'NOT_FOUND':
      notFound();
    // falls through (notFound throws)
    case 'FEATURE_DISABLED':
      return <FeatureOff audience={audience} />;
    case 'FORBIDDEN':
      return (
        <Page>
          <EmptyState
            title={audience === 'teacher' ? 'You don’t teach in this workspace' : 'You aren’t in a batch yet'}
            description={
              audience === 'teacher'
                ? 'Switch to a workspace where you teach, or set up your own.'
                : 'Ask your teacher for an invite link to join their batch.'
            }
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

function FeatureOff({ audience }: { audience: 'teacher' | 'student' }) {
  return (
    <Page>
      <FeatureOffState
        feature="Assignments and grading"
        action={
          audience === 'teacher' ? (
            <Button asChild variant="primary">
              <Link href="/teach/settings?section=features" variant="plain">
                Open feature settings
              </Link>
            </Button>
          ) : undefined
        }
      />
    </Page>
  );
}

export async function teacherPage(path: string, render: (ctx: TeacherContext) => Promise<ReactNode>) {
  let ctx: TeacherContext;
  try {
    // Request-time only: never touch the session while prerendering.
    await connection();
    ctx = await getTeacherContext();
  } catch (error) {
    return handle(error, path, 'teacher');
  }
  if (!isEnabled(ctx, 'assignments')) return <FeatureOff audience="teacher" />;
  try {
    return await render(ctx);
  } catch (error) {
    return handle(error, path, 'teacher');
  }
}

export async function studentPage(path: string, render: (ctx: StudentContext) => Promise<ReactNode>) {
  let ctx: StudentContext;
  try {
    // Request-time only: never touch the session while prerendering.
    await connection();
    ctx = await getStudentContext();
  } catch (error) {
    return handle(error, path, 'student');
  }
  if (!isEnabled(ctx, 'assignments')) return <FeatureOff audience="student" />;
  try {
    return await render(ctx);
  } catch (error) {
    return handle(error, path, 'student');
  }
}
