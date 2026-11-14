import { featureManifests } from '@/features/registry';
import { FEATURE_KEYS, type FeatureKey } from '@/lib/features/keys';
import { matchRouteFeature, type RouteFeatureTable } from './route-match';

export { isLearnCorePath, matchRouteFeature, type RouteFeatureTable } from './route-match';

/**
 * Maps an app path to the feature that owns it, so the /teach and /learn shells can show "not turned on" instead of
 * a feature's page when that feature is off. Built from the manifests' nav hrefs (so new pages are covered
 * automatically) plus the route ownership table for pages that have no nav item of their own.
 * Isomorphic and pure.
 */
const EXTRA_ROUTES: Readonly<Record<string, FeatureKey>> = {
  '/teach/classes': 'scheduling',
  '/teach/calendar': 'scheduling',
  '/teach/syllabus': 'syllabus',
  '/teach/planner': 'planner',
  '/teach/questions': 'class_qa',
  '/teach/library': 'content_library',
  '/teach/quizzes': 'quizzes',
  '/teach/assignments': 'assignments',
  '/teach/grading': 'assignments',
  '/teach/work': 'assignments',
  '/teach/students': 'student_insights',
  '/teach/messages': 'messaging',
  '/teach/notifications': 'notifications',
  '/learn/classes': 'scheduling',
  '/learn/calendar': 'scheduling',
  '/learn/questions': 'class_qa',
  '/learn/content': 'content_library',
  '/learn/library': 'content_library',
  '/learn/quizzes': 'quizzes',
  '/learn/assignments': 'assignments',
  '/learn/work': 'assignments',
  '/learn/marks': 'assignments',
  '/learn/attendance': 'attendance',
  '/learn/messages': 'messaging',
  '/learn/notifications': 'notifications',
};

/** Exact-match roots: the section home belongs to a feature only on the exact path. */
const EXACT_ROUTES: Readonly<Record<string, FeatureKey>> = {
  '/learn': 'student_portal',
};

function buildPrefixTable(): [string, FeatureKey][] {
  const table = new Map<string, FeatureKey>(Object.entries(EXTRA_ROUTES));
  for (const key of FEATURE_KEYS) {
    const nav = featureManifests[key].nav;
    for (const item of [...(nav?.teacher ?? []), ...(nav?.student ?? [])]) {
      // Section roots (/teach = dashboard, /learn = portal) are handled separately: they must not swallow every page.
      if (item.href === '/teach' || item.href === '/learn') continue;
      if (!table.has(item.href)) table.set(item.href, key);
    }
  }
  return [...table.entries()].sort((a, b) => b[0].length - a[0].length);
}

let cached: RouteFeatureTable | null = null;

/** The serialisable table the shells pass to their client route guard. */
export function routeFeatureTable(): RouteFeatureTable {
  cached ??= { prefixes: buildPrefixTable(), exact: Object.entries(EXACT_ROUTES) };
  return cached;
}

/** The feature that owns `pathname`, or null for core pages (settings, batches, onboarding…). */
export function featureForPath(pathname: string): FeatureKey | null {
  return matchRouteFeature(routeFeatureTable(), pathname);
}
