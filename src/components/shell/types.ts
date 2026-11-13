import type { ReactNode } from "react";
import type { BrandPreset } from "../ui/theme/brand-presets";

export type { NavGroup, NavItem } from "../ui/nav-types";

export type ShellVariant = "teacher" | "student" | "admin" | "institute";

export const SHELL_VARIANT_LABELS: Record<ShellVariant, string> = {
  teacher: "Teacher",
  student: "Student",
  admin: "Admin",
  institute: "Institute",
};

export const SHELL_HOME: Record<ShellVariant, string> = {
  teacher: "/teach",
  student: "/learn",
  admin: "/admin",
  institute: "/institute",
};

/** The signed-in person, as shown in the shell. */
export interface ShellUser {
  name: string;
  email?: string;
  avatarUrl?: string | null;
}

export type WorkspaceRole = "owner" | "admin" | "teacher" | "student";

export const WORKSPACE_ROLE_LABELS: Record<WorkspaceRole, string> = {
  owner: "Owner",
  admin: "Admin",
  teacher: "Teacher",
  student: "Student",
};

/** A workspace the user belongs to: their personal workspace or an institute. */
export interface Workspace {
  id: string;
  name: string;
  type: "personal" | "institute";
  role: WorkspaceRole;
  /** Overrides the default role label (e.g. "Head of physics"). */
  roleLabel?: string;
  /** Short line under the name (e.g. subject or city). */
  subtitle?: string;
  logoUrl?: string | null;
  /** Organisation brand: a preset, or a custom colour (#rrggbb) which wins over the preset. */
  brand?: BrandPreset | null;
  brandColor?: string | null;
}

/** A link in the user menu / account section of the phone "More" sheet. */
export interface AccountItem {
  id?: string;
  label: string;
  href: string;
  icon?: ReactNode | string;
}
