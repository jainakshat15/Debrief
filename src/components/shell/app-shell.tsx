"use client";

import { useMemo, useState, type CSSProperties, type ReactNode } from "react";
import NextLink from "next/link";
import { usePathname } from "next/navigation";
import { LogOut, Menu, PanelLeftClose, PanelLeftOpen, Search } from "lucide-react";
import { Avatar } from "../ui/avatar";
import { cn } from "../ui/cn";
import { CommandPalette, CommandPaletteTrigger, type CommandGroup } from "../ui/command-palette";
import { IconButton } from "../ui/icon-button";
import { NavList } from "../ui/nav-list";
import { isNavItemActive, type NavGroup, type NavItem } from "../ui/nav-types";
import { Sheet, SheetBody, SheetContent, SheetHeader, SheetTitle } from "../ui/sheet";
import { BrandStyle } from "../ui/theme/brand-style";
import type { BrandPreset } from "../ui/theme/brand-presets";
import { ThemeSwitch } from "../ui/theme/theme-switch";
import { BrandLogo, BrandMark } from "./brand-logo";
import { MobileTabBar, navKey } from "./mobile-tab-bar";
import { NavIcon } from "./nav-icon";
import { navIconMap } from "./nav-icons";
import { SHELL_HOME, SHELL_VARIANT_LABELS, type AccountItem, type ShellUser, type ShellVariant, type Workspace } from "./types";
import { UserMenu } from "./user-menu";
import { WorkspaceSwitcher } from "./workspace-switcher";

export interface AppShellProps {
  variant: ShellVariant;
  /** Navigation groups (already filtered by role and feature gates on the server). */
  nav: NavGroup[];
  user: ShellUser;
  /** Active workspace (teacher / institute shells). Its brand colours are applied to the whole app. */
  workspace?: Workspace;
  /** All workspaces the user can switch to. */
  workspaces?: Workspace[];
  /** Server action called with the chosen workspace id. */
  onWorkspaceSwitch?: (workspaceId: string) => void | Promise<unknown>;
  /** Links under the workspace list (e.g. "Join an institute"). */
  workspaceLinks?: AccountItem[];
  /** Profile, settings, help… (user menu and the phone account section). */
  accountItems?: AccountItem[];
  onSignOut?: () => void | Promise<unknown>;
  signOutHref?: string;
  /** Extra top bar content (desktop: after search; phone: hidden — put essentials in nav). */
  topbarSlot?: ReactNode;
  /** Usually a <NotificationBell>. */
  notifications?: ReactNode;
  /** Usually an <AssistantLauncher>; floats bottom right above the phone tab bar. */
  assistant?: ReactNode;
  /** Extra command palette groups (pages are added from `nav` automatically). */
  commandGroups?: CommandGroup[];
  /** Content at the bottom of the sidebar (e.g. class recorder status). */
  sidebarFooter?: ReactNode;
  /** The same content as icons, for the collapsed sidebar. */
  sidebarFooterCollapsed?: ReactNode;
  /** Brand when there is no workspace brand (e.g. the admin console). */
  brand?: BrandPreset;
  brandColor?: string;
  homeHref?: string;
  /** Initial sidebar state (read the `debrief-sidebar` cookie on the server to keep it across visits). */
  defaultSidebarCollapsed?: boolean;
  children: ReactNode;
}

export const SIDEBAR_COOKIE = "debrief-sidebar";

function flatten(groups: NavGroup[]): NavItem[] {
  return groups.flatMap((g) => g.items);
}

/** The nav item that matches the path best (longest href wins). */
function findActive(items: NavItem[], pathname: string | null): NavItem | null {
  let best: NavItem | null = null;
  for (const item of items) {
    if (isNavItemActive(item, pathname) && (!best || item.href.length > best.href.length)) best = item;
  }
  return best;
}

function badgeNumber(badge: NavItem["badge"]): number {
  return typeof badge === "number" ? badge : 0;
}

/**
 * The app frame for teachers, students, institute staff and admins.
 * Desktop: sticky, collapsible sidebar + top bar. Handheld (<= 900px): compact top bar, bottom tab bar
 * (first four pages + More sheet with the rest and the account section), content padded for the tab bar.
 */
export function AppShell({
  variant,
  nav,
  user,
  workspace,
  workspaces,
  onWorkspaceSwitch,
  workspaceLinks,
  accountItems = [],
  onSignOut,
  signOutHref,
  topbarSlot,
  notifications,
  assistant,
  commandGroups = [],
  sidebarFooter,
  sidebarFooterCollapsed,
  brand,
  brandColor,
  homeHref,
  defaultSidebarCollapsed = false,
  children,
}: AppShellProps) {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(defaultSidebarCollapsed);
  const [sheet, setSheet] = useState<false | "nav" | "account">(false);
  const [paletteOpen, setPaletteOpen] = useState(false);

  const home = homeHref ?? SHELL_HOME[variant];
  const roleLabel = SHELL_VARIANT_LABELS[variant];
  const allItems = useMemo(() => flatten(nav), [nav]);
  const tabItems = allItems.slice(0, 4);
  const moreItems = allItems.slice(4);
  const active = findActive(allItems, pathname);
  const activeKey = active ? navKey(active) : null;
  const moreActive = !!active && !tabItems.some((i) => navKey(i) === activeKey);
  const moreBadge = moreItems.reduce((sum, i) => sum + badgeNumber(i.badge), 0);
  const switchable = workspaces && workspaces.length > 0 ? workspaces : workspace ? [workspace] : [];

  const paletteGroups = useMemo<CommandGroup[]>(
    () => [
      ...nav.map((group, gi) => ({
        id: group.id ?? `nav-${gi}`,
        label: group.label ?? "Pages",
        items: group.items.map((item) => ({
          id: navKey(item),
          label: item.label,
          href: item.href,
          icon: <NavIcon icon={item.icon} />,
        })),
      })),
      ...commandGroups,
    ],
    [nav, commandGroups],
  );

  const toggleSidebar = () => {
    const next = !collapsed;
    setCollapsed(next);
    document.cookie = `${SIDEBAR_COOKIE}=${next ? "collapsed" : "expanded"}; path=/; max-age=31536000; SameSite=Lax`;
  };

  const closeSheet = () => setSheet(false);

  return (
    <div
      data-slot="app-shell"
      data-variant={variant}
      data-tabbar="true"
      data-sidebar={collapsed ? "collapsed" : "expanded"}
      style={{ "--shell-sidebar": collapsed ? "var(--sidebar-w-collapsed)" : "var(--sidebar-w)" } as CSSProperties}
      className="min-h-dvh md:grid md:grid-cols-[var(--shell-sidebar)_minmax(0,1fr)]"
    >
      <BrandStyle brand={workspace?.brand ?? brand} color={workspace?.brandColor ?? brandColor} />
      <a
        href="#main"
        className="sr-only z-(--z-tooltip) rounded-sm bg-accent px-3 py-2 font-semibold text-accent-contrast focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
      >
        Skip to content
      </a>

      {/* ---------- desktop sidebar ---------- */}
      <aside
        aria-label="Sidebar"
        className="sticky top-0 hidden h-dvh flex-col border-r border-line bg-surface md:flex"
      >
        <div className={cn("flex h-(--topbar-h) shrink-0 items-center gap-2 px-4", collapsed && "justify-center px-0")}>
          <NextLink href={home} className="rounded-sm focus-visible:focus-ring" aria-label="Debrief home">
            {collapsed ? <BrandMark /> : <BrandLogo />}
          </NextLink>
          {!collapsed && (
            <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[0.72rem] font-semibold tracking-[0.03em] text-ink-2">{roleLabel}</span>
          )}
        </div>

        {switchable.length > 0 && (
          <div className={cn("shrink-0 border-b border-line px-3 pb-3", collapsed && "flex justify-center px-0")}>
            {collapsed ? (
              <Avatar name={(workspace ?? switchable[0])?.name ?? ""} size="md" className="rounded-sm" />
            ) : (
              <WorkspaceSwitcher
                workspaces={switchable}
                activeId={workspace?.id}
                onSwitch={onWorkspaceSwitch}
                links={workspaceLinks}
              />
            )}
          </div>
        )}

        <div className={cn("min-h-0 flex-1 overflow-y-auto px-3 py-3", collapsed && "px-2")}>
          <NavList groups={nav} pathname={pathname} collapsed={collapsed} iconMap={navIconMap} />
        </div>

        {sidebarFooter && !collapsed && (
          <div className="shrink-0 px-3 py-3 empty:hidden">{sidebarFooter}</div>
        )}
        {sidebarFooterCollapsed && collapsed && (
          <div className="flex shrink-0 flex-col items-center gap-1 py-2 empty:hidden">{sidebarFooterCollapsed}</div>
        )}
        <div className={cn("flex shrink-0 border-t border-line p-2", collapsed ? "justify-center" : "justify-end")}>
          <IconButton
            label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            icon={collapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
            onClick={toggleSidebar}
            aria-expanded={!collapsed}
            size="sm"
          />
        </div>
      </aside>

      {/* ---------- top bar + content ---------- */}
      <div className="flex min-w-0 flex-col">
        <header
          data-slot="app-topbar"
          className={cn(
            "sticky top-0 z-(--z-sticky) flex h-(--topbar-h) items-center gap-2 border-b border-line bg-surface",
            "pr-[max(16px,env(safe-area-inset-right,0px))] pl-[max(16px,env(safe-area-inset-left,0px))] md:gap-3 md:px-(--gutter)",
            "max-md:h-14 max-md:pt-[env(safe-area-inset-top,0px)] max-md:box-content",
          )}
        >
          {/* phone: brand + role */}
          <div className="flex min-w-0 flex-1 items-center gap-2 md:hidden">
            <NextLink href={home} className="rounded-sm focus-visible:focus-ring" aria-label="Debrief home">
              <BrandLogo />
            </NextLink>
            <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[0.72rem] font-semibold text-ink-2">{roleLabel}</span>
          </div>

          {/* desktop: search + slot */}
          <div className="hidden min-w-0 flex-1 items-center gap-3 md:flex">
            <CommandPaletteTrigger onClick={() => setPaletteOpen(true)} />
            {topbarSlot}
          </div>

          <div className="flex shrink-0 items-center gap-1 md:gap-2">
            <IconButton
              className="md:hidden"
              label="Search"
              icon={<Search />}
              onClick={() => setPaletteOpen(true)}
              tooltip={false}
            />
            {notifications}
            <ThemeSwitch variant="toggle" className="max-md:hidden" />
            <UserMenu
              className="max-md:hidden"
              user={user}
              items={accountItems}
              onSignOut={onSignOut}
              signOutHref={signOutHref}
            />
            <IconButton
              className="md:hidden"
              label="Menu"
              icon={<Menu />}
              tooltip={false}
              aria-haspopup="dialog"
              aria-expanded={sheet === "account"}
              onClick={() => setSheet("account")}
            />
          </div>
        </header>

        <main
          id="main"
          tabIndex={-1}
          className="flex-1 px-(--gutter) pt-7 pb-16 outline-none max-md:pt-5 max-md:pb-[calc(28px+var(--mob-bottom))] max-sm:pt-4"
        >
          {children}
        </main>
      </div>

      {/* ---------- handheld navigation ---------- */}
      <MobileTabBar
        items={tabItems}
        activeKey={activeKey}
        moreActive={moreActive}
        moreOpen={sheet === "nav"}
        moreBadge={moreBadge}
        onMore={() => setSheet("nav")}
      />

      <Sheet open={sheet !== false} onOpenChange={(open) => (open ? undefined : closeSheet())}>
        <SheetContent side="bottom" className="md:hidden">
          <SheetHeader>
            <SheetTitle>{sheet === "account" ? "Menu" : "More"}</SheetTitle>
          </SheetHeader>
          <SheetBody className="flex flex-col gap-5">
            {moreItems.length > 0 && (
              <section aria-label="More pages" className={cn("grid gap-2", sheet === "account" && "order-1")}>
                <p className="eyebrow">Pages</p>
                <ul className="grid grid-cols-2 gap-1">
                  {moreItems.map((item) => {
                    const isActive = navKey(item) === activeKey;
                    return (
                      <li key={navKey(item)}>
                        <NextLink
                          href={item.href}
                          onClick={closeSheet}
                          aria-current={isActive ? "page" : undefined}
                          className={cn(
                            "flex min-h-11 items-center gap-2.5 rounded-sm px-2.5 py-2 leading-tight font-medium text-ink-2 hover:bg-surface-2 hover:text-ink focus-visible:focus-ring",
                            isActive && "bg-accent-soft text-accent-ink",
                          )}
                        >
                          <NavIcon icon={item.icon} />
                          <span className="grid min-w-0 flex-1">
                            <span className="break-words">{item.label}</span>
                            {typeof item.badge === "string" && item.badge !== "" && (
                              <span className="text-caption text-ink-3">{item.badge}</span>
                            )}
                          </span>
                          {typeof item.badge === "number" && item.badge !== 0 && (
                            <span className="shrink-0 text-caption text-ink-3 tabular">{item.badge}</span>
                          )}
                        </NextLink>
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}

            <section aria-label="Account" className="grid gap-3">
              <p className="eyebrow">Account</p>
              <div className="flex items-center gap-3">
                <Avatar name={user.name} src={user.avatarUrl ?? undefined} size="md" />
                <div className="grid min-w-0">
                  <span className="truncate font-semibold">{user.name}</span>
                  {user.email && <span className="truncate text-small text-ink-3">{user.email}</span>}
                </div>
              </div>
              {switchable.length > 0 && (
                <div className="rounded-md border border-line">
                  <WorkspaceSwitcher
                    workspaces={switchable}
                    activeId={workspace?.id}
                    onSwitch={onWorkspaceSwitch}
                    links={workspaceLinks}
                  />
                </div>
              )}
              <ThemeSwitch variant="segmented" showLabels className="flex w-full [&>button]:flex-1" />
              {accountItems.length > 0 && (
                <ul className="grid grid-cols-2 gap-1">
                  {accountItems.map((item) => (
                    <li key={item.id ?? item.href}>
                      <NextLink
                        href={item.href}
                        onClick={closeSheet}
                        className="flex min-h-11 items-center gap-2.5 rounded-sm px-2.5 py-2 font-medium text-ink-2 hover:bg-surface-2 hover:text-ink focus-visible:focus-ring"
                      >
                        <NavIcon icon={item.icon} />
                        {item.label}
                      </NextLink>
                    </li>
                  ))}
                </ul>
              )}
              <SignOut onSignOut={onSignOut} signOutHref={signOutHref} />
            </section>
          </SheetBody>
        </SheetContent>
      </Sheet>

      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} groups={paletteGroups} />

      {assistant}
    </div>
  );
}

function SignOut({ onSignOut, signOutHref }: Pick<AppShellProps, "onSignOut" | "signOutHref">) {
  const [pending, setPending] = useState(false);
  const cls =
    "flex min-h-11 w-full items-center justify-center gap-2 rounded-sm border border-line-strong bg-surface px-3 font-semibold text-ink hover:bg-surface-2 focus-visible:focus-ring disabled:opacity-60";
  if (onSignOut) {
    return (
      <button
        type="button"
        className={cls}
        disabled={pending}
        onClick={async () => {
          setPending(true);
          try {
            await onSignOut();
          } finally {
            setPending(false);
          }
        }}
      >
        <LogOut aria-hidden className="size-4" />
        {pending ? "Signing out…" : "Sign out"}
      </button>
    );
  }
  if (signOutHref) {
    return (
      <NextLink href={signOutHref} className={cls}>
        <LogOut aria-hidden className="size-4" />
        Sign out
      </NextLink>
    );
  }
  return null;
}
