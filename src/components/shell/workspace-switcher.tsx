"use client";

import { useTransition } from "react";
import NextLink from "next/link";
import { Check, ChevronsUpDown } from "lucide-react";
import { Avatar } from "../ui/avatar";
import { cn } from "../ui/cn";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import { Spinner } from "../ui/spinner";
import { NavIcon } from "./nav-icon";
import { WORKSPACE_ROLE_LABELS, type AccountItem, type Workspace } from "./types";

export interface WorkspaceSwitcherProps {
  workspaces: Workspace[];
  /** The active workspace id. */
  activeId?: string;
  /**
   * Called with the chosen workspace id. From a Server Component pass a server action
   * (it should set the active-workspace cookie and revalidate/redirect).
   */
  onSwitch?: (workspaceId: string) => void | Promise<unknown>;
  /** Extra links under the list, e.g. "Join an institute". */
  links?: AccountItem[];
  /** `sidebar`: full-width card. `compact`: name only (phone top bar). */
  appearance?: "sidebar" | "compact";
  className?: string;
}

export function workspaceRoleLabel(ws: Workspace): string {
  if (ws.roleLabel) return ws.roleLabel;
  if (ws.type === "personal") return "Personal workspace";
  return WORKSPACE_ROLE_LABELS[ws.role];
}

/** Lets a person move between their personal workspace and the institutes they belong to. */
export function WorkspaceSwitcher({ workspaces, activeId, onSwitch, links = [], appearance = "sidebar", className }: WorkspaceSwitcherProps) {
  const [pending, startTransition] = useTransition();
  const active = workspaces.find((w) => w.id === activeId) ?? workspaces[0];
  if (!active) return null;

  const personal = workspaces.filter((w) => w.type === "personal");
  const institutes = workspaces.filter((w) => w.type === "institute");
  const canSwitch = workspaces.length > 1 && !!onSwitch;

  const choose = (id: string) => {
    if (!onSwitch || id === active.id) return;
    startTransition(async () => {
      await onSwitch(id);
    });
  };

  const trigger =
    appearance === "sidebar" ? (
      <span className="flex min-w-0 flex-1 items-center gap-2.5 text-left">
        <Avatar name={active.name} src={active.logoUrl ?? undefined} size="md" className="rounded-sm" decorative />
        <span className="grid min-w-0 flex-1">
          <span className="truncate text-[0.9rem] font-semibold text-ink">{active.name}</span>
          <span className="truncate text-caption text-ink-3">{active.subtitle ?? workspaceRoleLabel(active)}</span>
        </span>
        {pending ? <Spinner size="xs" label="Switching workspace" /> : canSwitch && <ChevronsUpDown aria-hidden className="size-4 shrink-0 text-ink-3" />}
      </span>
    ) : (
      <span className="flex min-w-0 items-center gap-1.5">
        <span className="truncate text-small font-semibold text-ink">{active.name}</span>
        {pending ? <Spinner size="xs" label="Switching workspace" /> : canSwitch && <ChevronsUpDown aria-hidden className="size-3.5 shrink-0 text-ink-3" />}
      </span>
    );

  const triggerClass = cn(
    "flex min-w-0 items-center rounded-sm text-left transition-colors focus-visible:focus-ring",
    appearance === "sidebar" ? "w-full gap-2 p-2 hover:bg-surface-2" : "max-w-[46vw] px-1.5 py-1 hover:bg-surface-2",
    className,
  );

  if (!canSwitch && links.length === 0) {
    return (
      <div data-slot="workspace-switcher" className={cn(triggerClass, "hover:bg-transparent")}>
        {trigger}
      </div>
    );
  }

  const renderItem = (ws: Workspace) => {
    const selected = ws.id === active.id;
    return (
      <DropdownMenuItem
        key={ws.id}
        onSelect={() => choose(ws.id)}
        aria-current={selected ? "true" : undefined}
        className="gap-2.5 py-2"
        icon={<Avatar name={ws.name} src={ws.logoUrl ?? undefined} size="sm" className="rounded-xs" decorative />}
        trailing={selected ? <Check aria-label="Current workspace" className="size-4 text-accent-ink" /> : undefined}
      >
        <span className="grid min-w-0">
          <span className="truncate font-semibold">{ws.name}</span>
          <span className="truncate text-caption text-ink-3">{workspaceRoleLabel(ws)}</span>
        </span>
      </DropdownMenuItem>
    );
  };

  return (
    <DropdownMenu>
      {/* The accessible name starts with the visible text (WCAG 2.5.3 label in name): "<name> <role>, switch workspace". */}
      <DropdownMenuTrigger data-slot="workspace-switcher" className={triggerClass} disabled={pending}>
        {trigger}
        <span className="sr-only">, switch workspace</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-72 max-w-[calc(100vw-16px)]">
        {personal.length > 0 && (
          <DropdownMenuGroup>
            <DropdownMenuLabel>Your workspace</DropdownMenuLabel>
            {personal.map(renderItem)}
          </DropdownMenuGroup>
        )}
        {institutes.length > 0 && (
          <>
            {personal.length > 0 && <DropdownMenuSeparator />}
            <DropdownMenuGroup>
              <DropdownMenuLabel>Institutes</DropdownMenuLabel>
              {institutes.map(renderItem)}
            </DropdownMenuGroup>
          </>
        )}
        {links.length > 0 && (
          <>
            <DropdownMenuSeparator />
            {links.map((link) => (
              <DropdownMenuItem key={link.id ?? link.href} asChild>
                <NextLink href={link.href} className="gap-2.5">
                  <NavIcon icon={link.icon} className="text-ink-3" />
                  {link.label}
                </NextLink>
              </DropdownMenuItem>
            ))}
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
