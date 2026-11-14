/**
 * Request path plumbing shared by `src/proxy.ts` and server components (isomorphic, pure).
 *
 * Layouts don't receive the current path; the proxy copies it into the `x-pathname` request header so server
 * components can decide on the first render (onboarding redirect, "not turned on" state) instead of a client frame
 * that flashes a skeleton first. Read it with `getRequestPathname()` from `@/lib/routes`.
 */

export const PATHNAME_HEADER = 'x-pathname';
export const SEARCH_HEADER = 'x-search';

/** Sections that need a signed-in user. `/institute/new` and `/institute` are included (they redirect too). */
const PROTECTED_SECTIONS = ['/teach', '/learn', '/admin', '/institute'] as const;

export function isProtectedPath(pathname: string): boolean {
  return PROTECTED_SECTIONS.some((s) => pathname === s || pathname.startsWith(`${s}/`));
}

/** `/sign-in?next=<path + search>` for a protected page (the sign-in page re-validates `next` with `safeNext`). */
export function signInUrlFor(pathname: string, search = ''): string {
  return `/sign-in?next=${encodeURIComponent(`${pathname}${search}`)}`;
}

export function matchesPrefix(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}
