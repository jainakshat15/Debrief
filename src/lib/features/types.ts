import type { ComponentType } from 'react';
import type { ClassStatus } from '@/db/schema/classes';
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

/** lucide-react icon name in PascalCase, e.g. "CalendarDays". The shell resolves it with NAV_ICONS (components/shell/nav-icons.ts). */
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
  /** Other paths that belong to this item (e.g. its settings page). */
  also?: readonly string[];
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
  /**
   * Class statuses the tab shows for (e.g. a Recording tab only once the class was recorded). Omit to show the tab
   * for every status. Applied by the class page (`getClassTabs(effective, audience, { status })`).
   */
  statuses?: readonly ClassStatus[];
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
  /**
   * Where it sits on wide screens: `full` spans both columns (above the columns when it comes first in `order`,
   * below them otherwise), `side` is the narrow right column, `main` (default) the wide left one. Phones show one
   * column in `order`.
   */
  column?: 'main' | 'side' | 'full';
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
  /** Only shown to teachers with an AI feature on. */
  needsAi?: boolean;
  load: LazyComponent<SettingsSectionProps>;
}

/** Props of a classes-page header action (`/teach/classes`). */
export interface ClassesHeaderActionProps {
  orgId: string;
  teacherId: string;
}

/**
 * A button (or small menu) in the teacher classes page header, next to "Calendar" and "Schedule class" — e.g.
 * recording's "Record by link" / "Upload a recording". The component renders its own dialog and must handle its errors.
 */
export interface ClassesHeaderAction {
  id: string;
  order: number;
  load: LazyComponent<ClassesHeaderActionProps>;
}

/** Who a calendar is for and which window it shows. */
export type CalendarEventsQuery =
  | {
      audience: 'teacher';
      userId: string;
      /** The teacher's active workspace. */
      orgId: string;
      teacherId: string;
      from: Date;
      to: Date;
      /** The viewer's IANA time zone. */
      timeZone: string;
    }
  | {
      audience: 'student';
      userId: string;
      /** The student's roster entries across workspaces (roster id, workspace, active batches). */
      rosters: { studentId: string; orgId: string; batchIds: string[] }[];
      /**
       * Only the (teacher, workspace) pairs for which the contributing feature's student side is on — the calendar has
       * already filtered them. Return only events owned by these teachers.
       */
      teachers: { teacherId: string; orgId: string }[];
      from: Date;
      to: Date;
      timeZone: string;
    };

/** One event a feature adds to the scheduling calendar (teacher `/teach/calendar`, student `/learn/calendar`). */
export interface ContributedCalendarEvent {
  /** Unique across contributors, e.g. "asg_01…:due". */
  id: string;
  title: string;
  start: Date;
  /** 0 for a moment in time (a deadline). */
  durationMin: number;
  /** Short status/kind text, also read out to screen readers ("Due", "Planned"). */
  status?: string;
  subtitle?: string;
  href?: string;
  /** A calendar tone (see CalendarTone in components/ui); default "warning". */
  tone?: 'accent' | 'info' | 'warning' | 'danger' | 'success' | 'neutral';
  /** `planned` draws a dashed chip (not scheduled yet). Default `solid`. */
  variant?: 'solid' | 'planned';
  /** For the calendar's batch / subject filters. */
  batchIds: string[];
  subjectId: string | null;
}

/** The contributing module's default export. Must scope its queries by the query's teacher/workspace or students. */
export type CalendarEventsLoaderFn = (query: CalendarEventsQuery) => Promise<ContributedCalendarEvent[]>;

/**
 * Extra events on the scheduling calendar (e.g. assignment deadlines). Only effective features' contributions run;
 * for students, the calendar passes only the teachers whose student side of the feature is on.
 */
export interface CalendarEventsContribution {
  id: string;
  order: number;
  load: () => Promise<{ default: CalendarEventsLoaderFn }>;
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
  /** Buttons in the teacher classes page header. */
  classesHeaderActions?: readonly ClassesHeaderAction[];
  /** Extra events on the scheduling calendar (teacher and student). */
  calendarEvents?: readonly CalendarEventsContribution[];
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
