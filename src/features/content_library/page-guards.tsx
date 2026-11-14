import 'server-only';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { connection } from 'next/server';
import type { ReactNode } from 'react';
import { Button, ErrorState, FeatureOffState, Page } from '@/components/ui';
import { getStudentContext, getTeacherContext, type StudentContext, type TeacherContext } from '@/lib/context';
import { isAppError } from '@/lib/errors';
import { FEATURE_CATALOG } from '@/lib/features/catalog';
import type { FeatureKey } from '@/lib/features/keys';

/**
 * Page helpers for the content routes (teach/library, teach/quizzes, learn/content, learn/quizzes): resolve the
 * context, send signed-out people to sign in, and turn known errors into the right state. Pages must sit behind
 * <Suspense> (cacheComponents).
 */

export type Guarded<C> = { ok: true; ctx: C } | { ok: false; node: ReactNode };

function signIn(next: string): never {
  redirect(`/sign-in?next=${encodeURIComponent(next)}`);
}

export async function teacherPage(path: string, features: readonly FeatureKey[]): Promise<Guarded<TeacherContext>> {
  // Per-request data: opt out of prerendering before touching the session or env.
  await connection();
  let ctx: TeacherContext;
  try {
    ctx = await getTeacherContext();
  } catch (error) {
    if (isAppError(error) && error.code === 'UNAUTHENTICATED') signIn(path);
    if (isAppError(error) && error.code === 'FORBIDDEN') redirect('/learn');
    throw error;
  }
  const off = features.find((f) => !ctx.features.has(f));
  if (off) return { ok: false, node: <TeacherFeatureOff feature={off} /> };
  return { ok: true, ctx };
}

export async function studentPage(path: string, features: readonly FeatureKey[]): Promise<Guarded<StudentContext>> {
  await connection();
  let ctx: StudentContext;
  try {
    ctx = await getStudentContext();
  } catch (error) {
    if (isAppError(error) && error.code === 'UNAUTHENTICATED') signIn(path);
    if (isAppError(error) && error.code === 'FORBIDDEN') redirect('/teach');
    throw error;
  }
  const off = features.find((f) => !ctx.features.has(f));
  if (off) {
    return {
      ok: false,
      node: (
        <Page>
          <FeatureOffState feature={FEATURE_CATALOG[off].name} titleAs="h1" />
        </Page>
      ),
    };
  }
  return { ok: true, ctx };
}

export function TeacherFeatureOff({ feature }: { feature: FeatureKey }) {
  return (
    <Page>
      <FeatureOffState
        feature={FEATURE_CATALOG[feature].name}
        titleAs="h1"
        action={
          <Button asChild variant="primary">
            <Link href="/teach/settings/features">Open feature settings</Link>
          </Button>
        }
      />
    </Page>
  );
}

/**
 * Runs a loader and maps NOT_FOUND to the 404 page and FEATURE_DISABLED to the "isn't turned on" state.
 * Other errors bubble to the route's error boundary.
 */
export async function loadOr<T>(
  load: () => Promise<T>,
  audience: 'teacher' | 'student',
): Promise<{ ok: true; data: T } | { ok: false; node: ReactNode }> {
  try {
    return { ok: true, data: await load() };
  } catch (error) {
    if (isAppError(error) && error.code === 'NOT_FOUND') notFound();
    if (isAppError(error) && error.code === 'FEATURE_DISABLED') {
      const key = (error.feature ?? 'content_library') as FeatureKey;
      return {
        ok: false,
        node:
          audience === 'teacher' ? (
            <TeacherFeatureOff feature={key} />
          ) : (
            <Page>
              <FeatureOffState feature={FEATURE_CATALOG[key]?.name} titleAs="h1" />
            </Page>
          ),
      };
    }
    if (isAppError(error) && error.code === 'CONFLICT') {
      return {
        ok: false,
        node: (
          <Page>
            <ErrorState title="This can't be opened right now" description={error.message} />
          </Page>
        ),
      };
    }
    throw error;
  }
}
