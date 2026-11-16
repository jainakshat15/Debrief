"use client";

import { useTransition } from "react";
import NextLink from "next/link";
import { ChevronDown, LogOut, Monitor, Moon, Sun } from "lucide-react";
import { Avatar } from "../ui/avatar";
import { cn } from "../ui/cn";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import { isThemePreference } from "../ui/theme/brand-presets";
import { useTheme } from "../ui/theme/theme-provider";
import { NavIcon } from "./nav-icon";
import type { AccountItem, ShellUser } from "./types";

export interface UserMenuProps {
  user: ShellUser;
  /** Links such as Profile and Settings. */
  items?: AccountItem[];
  /** Server action (or client handler) that signs the user out. */
  onSignOut?: () => void | Promise<unknown>;
  /** Used when there is no `onSignOut` (e.g. a sign-out route). */
  signOutHref?: string;
  /** Show the theme choice inside the menu (default true). */
  showTheme?: boolean;
  /** `full`: avatar + first name. `compact`: avatar only (phones). */
  appearance?: "full" | "compact";
  className?: string;
}

const THEMES = [
  { value: "light", label: "Light", Icon: Sun },
  { value: "dark", label: "Dark", Icon: Moon },
  { value: "system", label: "System", Icon: Monitor },
] as const;

/** Avatar button with the person's account links, theme and sign out. */
export function UserMenu({ user, items = [], onSignOut, signOutHref, showTheme = true, appearance = "full", className }: UserMenuProps) {
  const { theme, setTheme } = useTheme();
  const [signingOut, startSignOut] = useTransition();
  const firstName = user.name.split(/\s+/)[0] ?? user.name;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        data-slot="user-menu"
        // Compact (avatar only) has no visible text, so it is labelled; the full button is named by its visible
        // first name plus screen-reader text, so the name contains what people see (WCAG 2.5.3).
        aria-label={appearance === "compact" ? `Account menu for ${user.name}` : undefined}
        className={cn(
          "inline-flex h-(--control-h) items-center gap-2 rounded-full border border-line bg-surface pr-2.5 pl-1 text-small font-semibold text-ink transition-colors hover:bg-surface-2 focus-visible:focus-ring",
          appearance === "compact" && "size-(--control-h) justify-center border-transparent p-0 pr-0 pl-0",
          className,
        )}
      >
        <Avatar name={user.name} src={user.avatarUrl ?? undefined} size="sm" decorative />
        {appearance === "full" && (
          <>
            <span className="max-w-[10rem] truncate">{firstName}</span>
            <span className="sr-only">, account menu for {user.name}</span>
            <ChevronDown aria-hidden className="size-3.5 text-ink-3" />
          </>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel className="grid gap-0.5 py-2 normal-case tracking-normal">
          <span className="truncate text-small font-semibold text-ink">{user.name}</span>
          {user.email && <span className="truncate text-caption font-normal text-ink-3">{user.email}</span>}
        </DropdownMenuLabel>
        {items.length > 0 && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              {items.map((item) => (
                <DropdownMenuItem key={item.id ?? item.href} asChild>
                  <NextLink href={item.href} className="gap-2.5">
                    <NavIcon icon={item.icon} className="text-ink-3" />
                    {item.label}
                  </NextLink>
                </DropdownMenuItem>
              ))}
            </DropdownMenuGroup>
          </>
        )}
        {showTheme && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel>Theme</DropdownMenuLabel>
            <DropdownMenuRadioGroup
              value={theme}
              onValueChange={(value) => {
                if (isThemePreference(value)) setTheme(value);
              }}
            >
              {THEMES.map(({ value, label, Icon }) => (
                <DropdownMenuRadioItem key={value} value={value} onSelect={(e) => e.preventDefault()}>
                  <Icon aria-hidden className="size-4 text-ink-3" />
                  {label}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </>
        )}
        {(onSignOut || signOutHref) && (
          <>
            <DropdownMenuSeparator />
            {onSignOut ? (
              <DropdownMenuItem
                disabled={signingOut}
                onSelect={() => {
                  startSignOut(async () => {
                    await onSignOut();
                  });
                }}
                icon={<LogOut />}
              >
                {signingOut ? "Signing out…" : "Sign out"}
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem asChild>
                <NextLink href={signOutHref ?? "/"} className="gap-2.5">
                  <LogOut aria-hidden className="size-4 text-ink-3" />
                  Sign out
                </NextLink>
              </DropdownMenuItem>
            )}
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
