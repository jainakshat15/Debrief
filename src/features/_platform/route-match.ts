import type { FeatureKey } from '@/lib/features/keys';

/** Path → feature table (built on the server from the manifests, see ./route-features.ts). Client-safe. */
export interface RouteFeatureTable {
  /** Longest prefix first. */
  prefixes: [string, FeatureKey][];
  exact: [string, FeatureKey][];
}

export function matchRouteFeature(table: RouteFeatureTable, pathname: string): FeatureKey | null {
  const path = pathname.replace(/\/+$/, '') || '/';
  const exact = table.exact.find(([p]) => p === path);
  if (exact) return exact[1];
  for (const [prefix, key] of table.prefixes) {
    if (path === prefix || path.startsWith(`${prefix}/`)) return key;
  }
  return null;
}

/** Core student pages that work even when the student portal is off for every teacher. */
export function isLearnCorePath(pathname: string): boolean {
  return /^\/learn\/(settings|join)(\/|$)/.test(pathname);
}
