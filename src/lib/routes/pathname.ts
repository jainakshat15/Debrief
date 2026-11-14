import 'server-only';
import { headers } from 'next/headers';
import { PATHNAME_HEADER, SEARCH_HEADER } from '@/lib/request-path';

/**
 * The path of the page being rendered, from the `x-pathname` header set by `src/proxy.ts`. Null when the proxy
 * didn't run (e.g. tests, or a route outside its matcher).
 *
 * Layouts are not re-rendered on client-side navigations, so this reflects the request that rendered the layout:
 * use it for decisions on the first render (server redirects, the initial "not turned on" state), and keep a
 * `usePathname()`-based client check for soft navigations.
 */
export async function getRequestPathname(): Promise<string | null> {
  const h = await headers();
  return h.get(PATHNAME_HEADER);
}

/** Path plus query string ("/teach/classes?view=week"), or null without the proxy. */
export async function getRequestUrlPath(): Promise<string | null> {
  const h = await headers();
  const path = h.get(PATHNAME_HEADER);
  return path === null ? null : `${path}${h.get(SEARCH_HEADER) ?? ''}`;
}
