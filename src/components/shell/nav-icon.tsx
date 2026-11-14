import { isValidElement, type ReactNode } from "react";
import { cn } from "../ui/cn";
import { navIconMap } from "./nav-icons";

/** Renders a nav icon given as a NAV_ICONS name (PascalCase lucide name, e.g. "CalendarDays") or a ReactNode. */
export function NavIcon({ icon, className }: { icon: ReactNode | string | undefined; className?: string }) {
  if (icon == null || icon === false) return null;
  if (typeof icon === "string") {
    const Icon = navIconMap[icon];
    return Icon ? <Icon aria-hidden className={cn("size-[18px] shrink-0", className)} strokeWidth={1.8} /> : null;
  }
  if (isValidElement(icon)) return <span aria-hidden className={cn("inline-flex shrink-0 [&_svg]:size-[18px]", className)}>{icon}</span>;
  return null;
}
