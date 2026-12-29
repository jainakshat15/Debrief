import type { AssistantTool } from '@/lib/ai/tools';
import { FEATURE_KEYS, isFeatureKey, type FeatureKey, type ModuleKey } from '@/lib/features/keys';
import type {
  ContributionKind,
  ContributionOf,
  CoreModuleManifest,
  FeatureManifest,
  FileAccessRequest,
  NavAudience,
  NavItem,
} from '@/lib/features/types';
import { manifest as platformModuleManifest } from './_platform/manifest';
import { manifest as adminModuleManifest } from './_admin/manifest';
import { manifest as schedulingManifest } from './scheduling/manifest';
import { manifest as syllabusManifest } from './syllabus/manifest';
import { manifest as plannerManifest } from './planner/manifest';
import { manifest as recordingManifest } from './recording/manifest';
import { manifest as attendanceManifest } from './attendance/manifest';
import { manifest as summariesManifest } from './summaries/manifest';
import { manifest as classQaManifest } from './class_qa/manifest';
import { manifest as contentLibraryManifest } from './content_library/manifest';
import { manifest as aiContentManifest } from './ai_content/manifest';
import { manifest as quizzesManifest } from './quizzes/manifest';
import { manifest as difficultyManifest } from './difficulty/manifest';
import { manifest as assignmentsManifest } from './assignments/manifest';
import { manifest as messagingManifest } from './messaging/manifest';
import { manifest as notificationsManifest } from './notifications/manifest';
import { manifest as dashboardManifest } from './dashboard/manifest';
import { manifest as studentInsightsManifest } from './student_insights/manifest';
import { manifest as assistantManifest } from './assistant/manifest';
import { manifest as studentPortalManifest } from './student_portal/manifest';

/**
 * The module registry: the only bridge between the platform core and feature modules.
 * One import line per module (above) — later phases never need to edit this file.
 * Stays light and server-safe: contributions are lazy loaders.
 */

export const featureManifests: { readonly [K in FeatureKey]: FeatureManifest } = {
  scheduling: schedulingManifest,
  syllabus: syllabusManifest,
  planner: plannerManifest,
  recording: recordingManifest,
  attendance: attendanceManifest,
  summaries: summariesManifest,
  class_qa: classQaManifest,
  content_library: contentLibraryManifest,
  ai_content: aiContentManifest,
  quizzes: quizzesManifest,
  difficulty: difficultyManifest,
  assignments: assignmentsManifest,
  messaging: messagingManifest,
  notifications: notificationsManifest,
  dashboard: dashboardManifest,
  student_insights: studentInsightsManifest,
  assistant: assistantManifest,
  student_portal: studentPortalManifest,
};

/** Always-on internal modules (core screens and the admin console). */
export const coreModules: readonly CoreModuleManifest[] = [platformModuleManifest, adminModuleManifest];

type AnyModule = FeatureManifest | CoreModuleManifest;

/** Core modules first, then features in catalog order. */
export const allModules: readonly AnyModule[] = [
  ...coreModules,
  ...FEATURE_KEYS.map((k) => featureManifests[k]),
];

export function getManifest(key: FeatureKey): FeatureManifest {
  return featureManifests[key];
}

/** Core modules are always on; a feature is on when it is in the effective set. */
export function isModuleOn(key: ModuleKey, effective: ReadonlySet<FeatureKey>): boolean {
  return isFeatureKey(key) ? effective.has(key) : true;
}

function byOrderThenLabel(a: NavItem, b: NavItem): number {
  return a.order - b.order || a.label.localeCompare(b.label);
}

/**
 * Nav items for a shell. Core nav is always included; feature nav only when the feature is effective.
 * For the student shell pass the student's (union) feature set.
 */
export function getNav(audience: NavAudience, effective: ReadonlySet<FeatureKey>): NavItem[] {
  const seen = new Set<string>();
  const out: NavItem[] = [];
  for (const m of allModules) {
    if (!isModuleOn(m.key, effective)) continue;
    for (const item of m.nav?.[audience] ?? []) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      out.push(item);
    }
  }
  return out.sort(byOrderThenLabel);
}

function orderOf(value: unknown): number {
  return typeof value === 'object' && value !== null && 'order' in value && typeof value.order === 'number'
    ? value.order
    : 0;
}

function audienceOf(value: unknown): string | null {
  return typeof value === 'object' &&
    value !== null &&
    'audience' in value &&
    typeof value.audience === 'string'
    ? value.audience
    : null;
}

/**
 * UI contributions of effective modules (class tabs, dashboard widgets, student home widgets, settings sections),
 * sorted by `order`. `filter.audience` applies to contributions that carry an audience (class tabs).
 *
 *   const tabs = getContributions(ctx.features, 'classTabs', { audience: 'teacher' });
 */
export function getContributions<K extends ContributionKind>(
  effective: ReadonlySet<FeatureKey>,
  kind: K,
  filter: { audience?: 'teacher' | 'student' } = {},
): Array<ContributionOf<K> & { module: ModuleKey }> {
  const out: Array<ContributionOf<K> & { module: ModuleKey }> = [];
  for (const m of allModules) {
    if (!isModuleOn(m.key, effective)) continue;
    const list = (m[kind] ?? []) as readonly ContributionOf<K>[];
    for (const item of list) {
      const audience = audienceOf(item);
      if (filter.audience && audience !== null && audience !== filter.audience) continue;
      out.push({ ...item, module: m.key });
    }
  }
  return out.sort((a, b) => orderOf(a) - orderOf(b));
}

function isAssistantTool(value: unknown): value is AssistantTool {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.name === 'string' &&
    typeof v.feature === 'string' &&
    (v.kind === 'read' || v.kind === 'action') &&
    typeof v.run === 'function'
  );
}

/** Loads the assistant tools of effective modules; each tool's own feature must be effective too. */
export async function loadAssistantToolsFor(effective: ReadonlySet<FeatureKey>): Promise<AssistantTool[]> {
  const loaders = allModules
    .filter((m) => isModuleOn(m.key, effective))
    .flatMap((m) => (m.assistantTools ? [m.assistantTools] : []));
  const modules = await Promise.all(loaders.map((load) => load()));
  return modules
    .flatMap((mod) => mod.assistantTools)
    .filter(isAssistantTool)
    .filter((tool) => effective.has(tool.feature) && (tool.available?.() ?? true));
}

/**
 * Asks the module that owns a file (`files.feature`) whether a viewer may read it. Owners and workspace admins are
 * checked by the files route before this; returns false when the module has no checker.
 */
export async function canReadFileViaModule(req: FileAccessRequest): Promise<boolean> {
  const key = req.file.feature;
  if (!key) return false;
  const owner = isFeatureKey(key) ? featureManifests[key] : coreModules.find((m) => m.key === key);
  if (!owner?.fileAccess) return false;
  const { canReadFile } = await owner.fileAccess();
  return canReadFile(req);
}
