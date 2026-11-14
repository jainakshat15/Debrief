import type { ClassStatus } from '@/db/schema/classes';
import { getContributions } from '@/features/registry';
import type { FeatureKey, ModuleKey } from '@/lib/features/keys';
import type { ClassTab } from '@/lib/features/types';

/**
 * The class page tab registry.
 *
 * Any feature adds a tab to `/teach/classes/[classId]` (audience `teacher`) or `/learn/classes/[classId]`
 * (audience `student`) by listing it in its manifest:
 *
 *   classTabs: [{ id: 'attendance.attendance', label: 'Attendance', order: 35, audience: 'teacher',
 *                 component: () => import('./attendance-tab.contribution') }]
 *
 * The page shows only tabs of features that are effective — for teachers the active workspace's features, for
 * students the class teacher's student-side features — sorted by `order` (ties: registry order). A tab may limit
 * itself to some class statuses with `statuses: ['completed', 'ready', …]` (omit = every status). The URL keeps the
 * active tab in `?tab=<slug>`, where slug = the part of `id` after the last dot, minus a `-student`/`-teacher`
 * suffix ("summaries.summary-student" → "summary"); a slug appears once per audience (first wins). Default tab: Details
 * for upcoming classes, otherwise the first other tab (see `pickClassTab`). Each tab component is an async Server Component receiving `ClassTabProps { classId, orgId, audience }`;
 * the page has already checked the viewer may see the class, but the tab must still scope its own queries by
 * `orgId` and the viewer. A tab renders its own empty state for classes it has nothing for yet (e.g. a Summary tab on
 * a class that hasn't happened).
 */
export interface ResolvedClassTab {
  id: string;
  slug: string;
  label: string;
  order: number;
  module: ModuleKey;
  component: ClassTab['component'];
}

export function tabSlug(id: string): string {
  const i = id.lastIndexOf('.');
  return (i >= 0 ? id.slice(i + 1) : id).toLowerCase().replace(/-(student|teacher)$/, '');
}

/** True when a tab with this `statuses` filter shows for a class in `status` (no filter or no status = shown). */
export function tabShowsForStatus(statuses: readonly ClassStatus[] | undefined, status: ClassStatus | undefined) {
  return !statuses || status === undefined || statuses.includes(status);
}

export function getClassTabs(
  effective: ReadonlySet<FeatureKey>,
  audience: 'teacher' | 'student',
  options: { status?: ClassStatus } = {},
): ResolvedClassTab[] {
  const seen = new Set<string>();
  const out: ResolvedClassTab[] = [];
  for (const t of getContributions(effective, 'classTabs', { audience })) {
    if (t.audience !== audience) continue;
    if (!tabShowsForStatus(t.statuses, options.status)) continue;
    const slug = tabSlug(t.id);
    if (seen.has(slug)) continue;
    seen.add(slug);
    out.push({ id: t.id, slug, label: t.label, order: t.order, module: t.module, component: t.component });
  }
  return out;
}

/** The Details tab (scheduling) — the default for classes that haven't happened yet. */
export const DETAILS_TAB_SLUG = 'details';

/**
 * The tab for `?tab=`. Without one: upcoming classes open on Details; classes that already happened open on the
 * first tab after Details (Summary when `summaries` is on), so recordings and summaries lead once they exist.
 */
export function pickClassTab(
  tabs: readonly ResolvedClassTab[],
  requested: string | undefined | null,
  upcoming: boolean,
): ResolvedClassTab | null {
  const asked = tabs.find((t) => t.slug === requested);
  if (asked) return asked;
  if (upcoming) return tabs.find((t) => t.slug === DETAILS_TAB_SLUG) ?? tabs[0] ?? null;
  return tabs.find((t) => t.slug !== DETAILS_TAB_SLUG) ?? tabs[0] ?? null;
}
