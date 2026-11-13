import type { ComponentType } from 'react';
import type { CoreModuleKey, FeatureKey } from './keys';

export type FeatureCategory =
  'classes' | 'recording' | 'content' | 'work' | 'communication' | 'insights' | 'ai' | 'students';

/** Static facts about a feature (see ./catalog.ts). */
export interface FeatureDefinition {
  key: FeatureKey;
  name: string;
  /** One sentence for the feature picker and admin console. */
  description: string;
  category: FeatureCategory;
  dependsOn: readonly FeatureKey[];
  /** Default monthly price in paise; the admin overrides it in platform_features. */
  defaultPricePaise: number;
  teacherFacing: boolean;
  studentFacing: boolean;
  /** "What students get", one line for the feature picker; null when the feature has no student side. */
  studentBenefit: string | null;
}

/** lucide-react icon name in PascalCase, e.g. "CalendarDays". The shell resolves it. */
export type IconName = string;

export type NavAudience = 'teacher' | 'student' | 'admin' | 'institute';

export interface NavItem {
  /** Stable id, unique across all manifests (e.g. "scheduling.calendar"). */
  id: string;
  label: string;
  href: string;
  icon: IconName;
  /** How the shell decides the item is active. Default "prefix". */
  match?: 'exact' | 'prefix';
  /** Lower comes first. */
  order: number;
  /** Optional group heading in the sidebar ("Teach", "Content", …). */
  group?: string;
}

/** A lazily loaded component: `() => import('./components/foo')`. Keeps the registry light and server-safe. */
export type LazyComponent<P> = () => Promise<{ default: ComponentType<P> }>;

export interface ClassTabProps {
  classId: string;
  orgId: string;
  audience: 'teacher' | 'student';
}

export interface ClassTab {
  id: string;
  label: string;
  order: number;
  audience: 'teacher' | 'student';
  component: LazyComponent<ClassTabProps>;
}

export interface DashboardWidgetProps {
  orgId: string;
  teacherId: string;
}

export interface DashboardWidget {
  id: string;
  /** Counters render in the top row (Work to grade, Classes to review, Waiting for your reply, Students falling behind). */
  kind: 'counter' | 'panel';
  order: number;
  load: LazyComponent<DashboardWidgetProps>;
}

export interface StudentHomeWidgetProps {
  userId: string;
  /** Roster ids of the viewer across workspaces. */
  studentIds: string[];
}

export interface StudentHomeWidget {
  id: string;
  order: number;
  load: LazyComponent<StudentHomeWidgetProps>;
}

export interface SettingsSectionProps {
  userId: string;
  orgId: string;
}

export interface SettingsSection {
  id: string;
  label: string;
  order: number;
  load: LazyComponent<SettingsSectionProps>;
}

/** A module's assistant tools, loaded lazily. The tool type lives in `@/lib/ai/tools`. */
export type AssistantToolsLoader = () => Promise<{ assistantTools: readonly unknown[] }>;

/** The file and viewer an access check is about (`/api/files/[id]`). */
export interface FileAccessRequest {
  file: { id: string; orgId: string | null; ownerId: string | null; purpose: string; feature: string | null };
  viewer: { userId: string; isPlatformAdmin: boolean };
}

/**
 * Lets a feature grant read access to files it owns (e.g. a student opening a content file shared with them).
 * The file's owner and workspace admins always have access; everyone else needs a checker to say yes.
 */
export type FileAccessLoader = () => Promise<{ canReadFile: (req: FileAccessRequest) => Promise<boolean> }>;

/** UI and integration points a module contributes. All optional. */
export interface ModuleContributions {
  nav?: {
    teacher?: readonly NavItem[];
    student?: readonly NavItem[];
    admin?: readonly NavItem[];
    institute?: readonly NavItem[];
  };
  classTabs?: readonly ClassTab[];
  dashboardWidgets?: readonly DashboardWidget[];
  studentHomeWidgets?: readonly StudentHomeWidget[];
  settingsSections?: readonly SettingsSection[];
  assistantTools?: AssistantToolsLoader;
  /** Read access to files with `files.feature = <this key>`. */
  fileAccess?: FileAccessLoader;
}

export type ContributionKind = Exclude<keyof ModuleContributions, 'nav' | 'assistantTools' | 'fileAccess'>;
export type ContributionOf<K extends ContributionKind> = NonNullable<ModuleContributions[K]>[number];

/** A switchable feature module (src/features/<key>/manifest.ts). */
export interface FeatureManifest extends FeatureDefinition, ModuleContributions {}

/** An always-on internal module (src/features/_platform, src/features/_admin). */
export interface CoreModuleManifest extends ModuleContributions {
  key: CoreModuleKey;
  name: string;
  description: string;
}
