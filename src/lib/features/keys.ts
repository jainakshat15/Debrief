/**
 * The 18 switchable feature keys. Fixed: adding a key means a catalog entry (./catalog.ts), a manifest in
 * src/features/<key>/manifest.ts, a registry entry, and a platform_features seed row with status `off`.
 */
export const FEATURE_KEYS = [
  'scheduling',
  'syllabus',
  'planner',
  'recording',
  'attendance',
  'summaries',
  'class_qa',
  'content_library',
  'ai_content',
  'quizzes',
  'difficulty',
  'assignments',
  'messaging',
  'notifications',
  'dashboard',
  'student_insights',
  'assistant',
  'student_portal',
] as const;

export type FeatureKey = (typeof FEATURE_KEYS)[number];

export function isFeatureKey(value: unknown): value is FeatureKey {
  return typeof value === 'string' && (FEATURE_KEYS as readonly string[]).includes(value);
}

/**
 * Always-on internal modules (not switchable, not priced, not in FEATURE_KEYS): core teacher/student screens
 * (`_platform`: profile, onboarding, batches, invites, institutes) and the admin console (`_admin`).
 */
export const CORE_MODULE_KEYS = ['_platform', '_admin'] as const;
export type CoreModuleKey = (typeof CORE_MODULE_KEYS)[number];

export type ModuleKey = FeatureKey | CoreModuleKey;

export const FEATURE_STATUSES = ['off', 'beta', 'on'] as const;
export type FeatureStatus = (typeof FEATURE_STATUSES)[number];
