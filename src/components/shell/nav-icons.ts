import {
  Award,
  BarChart3,
  Bell,
  BookOpen,
  Bot,
  Building2,
  Calendar,
  CalendarClock,
  CalendarDays,
  ClipboardCheck,
  ClipboardList,
  CreditCard,
  FileText,
  Flag,
  GraduationCap,
  House,
  IndianRupee,
  Laptop,
  Layers,
  LayoutDashboard,
  Library,
  ListChecks,
  MessageSquare,
  MessagesSquare,
  Mic,
  NotebookPen,
  Palette,
  Puzzle,
  ScrollText,
  Settings,
  Sparkles,
  ToggleLeft,
  ToggleRight,
  Trophy,
  User,
  UserCheck,
  Users,
  UsersRound,
  Video,
  type LucideIcon,
} from 'lucide-react';

/**
 * Icons that nav data can reference by name, so feature manifests stay JSX-free. Keys are the lucide-react
 * component names in PascalCase (`{ label: "Classes", href: "/teach/classes", icon: "Video" }`), exactly what
 * manifests declare. Only the icons listed here are bundled (never import all of lucide into the shell); adding a
 * manifest icon means adding it here — `src/features/_platform/shell/nav.test.ts` fails when a manifest names an unknown icon.
 */
export const NAV_ICONS = {
  Award,
  BarChart3,
  Bell,
  BookOpen,
  Bot,
  Building2,
  Calendar,
  CalendarClock,
  CalendarDays,
  ClipboardCheck,
  ClipboardList,
  CreditCard,
  FileText,
  Flag,
  GraduationCap,
  /** lucide's `Home` is an alias of `House`; both names resolve. */
  Home: House,
  House,
  IndianRupee,
  Laptop,
  Layers,
  LayoutDashboard,
  Library,
  ListChecks,
  MessageSquare,
  MessagesSquare,
  Mic,
  NotebookPen,
  Palette,
  Puzzle,
  ScrollText,
  Settings,
  Sparkles,
  ToggleLeft,
  ToggleRight,
  Trophy,
  User,
  UserCheck,
  Users,
  UsersRound,
  Video,
} satisfies Record<string, LucideIcon>;

export type NavIconName = keyof typeof NAV_ICONS;

export const navIconMap: Readonly<Record<string, LucideIcon>> = NAV_ICONS;

/** True when `name` is an icon the shells can render. */
export function isNavIconName(name: string): name is NavIconName {
  return Object.hasOwn(NAV_ICONS, name);
}
