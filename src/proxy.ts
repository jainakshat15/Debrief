import { getSessionCookie } from 'better-auth/cookies';
import { NextResponse, type NextRequest } from 'next/server';
import { isProtectedPath, PATHNAME_HEADER, SEARCH_HEADER, signInUrlFor } from '@/lib/request-path';

/**
 * Next 16 proxy (formerly middleware). Runs before every page request, including client-side navigations:
 *
 * - copies the path into the `x-pathname` / `x-search` request headers (client-sent values are overwritten), so
 *   server components can gate on the path (onboarding redirect, feature guard) on the first render;
 * - sends visitors without a session cookie on protected sections straight to sign-in, keeping where they were going.
 *
 * It only checks that a session cookie exists (no database access here): the shells and every action/route still
 * verify the session for real, so a forged cookie just gets the normal sign-in redirect one step later.
 */
export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  if (isProtectedPath(pathname) && !getSessionCookie(request, { cookiePrefix: 'debrief' })) {
    return NextResponse.redirect(new URL(signInUrlFor(pathname, search), request.url));
  }
  const headers = new Headers(request.headers);
  headers.set(PATHNAME_HEADER, pathname);
  headers.set(SEARCH_HEADER, search);
  return NextResponse.next({ request: { headers } });
}

export const config = {
  // Pages only: not API routes, Next internals or static files.
  matcher: ['/((?!api/|_next/static|_next/image|favicon\\.ico|.*\\.(?:png|jpg|jpeg|gif|svg|webp|ico|txt|xml|webmanifest)$).*)'],
};
