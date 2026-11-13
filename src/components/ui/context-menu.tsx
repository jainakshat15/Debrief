"use client";

import type { ComponentProps, ReactNode } from "react";
import { ContextMenu as Menu } from "radix-ui";
import { Check, ChevronRight, Circle } from "lucide-react";
import { cn } from "./cn";
import { menuContentClass, menuDangerClass, menuItemClass, menuLabelClass, menuSeparatorClass } from "./dropdown-menu";

/**
 * Right-click (desktop) / long-press (touch) menu. Never the only way to reach an action: offer the same
 * actions in a visible DropdownMenu or button too.
 */
export const ContextMenu = Menu.Root;
export const ContextMenuTrigger = Menu.Trigger;
export const ContextMenuGroup = Menu.Group;
export const ContextMenuSub = Menu.Sub;
export const ContextMenuRadioGroup = Menu.RadioGroup;

const contextContentClass = cn(
  menuContentClass,
  "max-h-(--radix-context-menu-content-available-height) origin-(--radix-context-menu-content-transform-origin)",
);

export function ContextMenuContent({ className, ...props }: ComponentProps<typeof Menu.Content>) {
  return (
    <Menu.Portal>
      <Menu.Content data-slot="context-menu-content" collisionPadding={8} className={cn(contextContentClass, className)} {...props} />
    </Menu.Portal>
  );
}

export interface ContextMenuItemProps extends ComponentProps<typeof Menu.Item> {
  icon?: ReactNode;
  shortcut?: string;
  tone?: "default" | "danger";
  inset?: boolean;
}

export function ContextMenuItem({ className, icon, shortcut, tone = "default", inset, children, asChild, ...props }: ContextMenuItemProps) {
  const classes = cn(menuItemClass, tone === "danger" && menuDangerClass, inset && "pl-9", className);
  if (asChild) {
    return (
      <Menu.Item data-slot="context-menu-item" asChild className={classes} {...props}>
        {children}
      </Menu.Item>
    );
  }
  return (
    <Menu.Item
      data-slot="context-menu-item"
      className={classes}
      {...props}
    >
      {icon}
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {shortcut && <ContextMenuShortcut>{shortcut}</ContextMenuShortcut>}
    </Menu.Item>
  );
}

export function ContextMenuCheckboxItem({ className, children, ...props }: ComponentProps<typeof Menu.CheckboxItem>) {
  return (
    <Menu.CheckboxItem data-slot="context-menu-checkbox-item" className={cn(menuItemClass, "pl-9", className)} {...props}>
      <span className="absolute left-2.5 grid size-4 place-items-center">
        <Menu.ItemIndicator>
          <Check className="text-accent-ink!" />
        </Menu.ItemIndicator>
      </span>
      {children}
    </Menu.CheckboxItem>
  );
}

export function ContextMenuRadioItem({ className, children, ...props }: ComponentProps<typeof Menu.RadioItem>) {
  return (
    <Menu.RadioItem data-slot="context-menu-radio-item" className={cn(menuItemClass, "pl-9", className)} {...props}>
      <span className="absolute left-2.5 grid size-4 place-items-center">
        <Menu.ItemIndicator>
          <Circle className="size-2! fill-current text-accent-ink!" />
        </Menu.ItemIndicator>
      </span>
      {children}
    </Menu.RadioItem>
  );
}

export function ContextMenuLabel({ className, inset, ...props }: ComponentProps<typeof Menu.Label> & { inset?: boolean }) {
  return <Menu.Label data-slot="context-menu-label" className={cn(menuLabelClass, inset && "pl-9", className)} {...props} />;
}

export function ContextMenuSeparator({ className, ...props }: ComponentProps<typeof Menu.Separator>) {
  return <Menu.Separator data-slot="context-menu-separator" className={cn(menuSeparatorClass, className)} {...props} />;
}

export function ContextMenuShortcut({ className, ...props }: ComponentProps<"span">) {
  return <span data-slot="context-menu-shortcut" className={cn("ml-auto pl-4 text-caption tracking-wide text-ink-3 max-md:hidden", className)} {...props} />;
}

export function ContextMenuSubTrigger({ className, icon, inset, children, ...props }: ComponentProps<typeof Menu.SubTrigger> & { icon?: ReactNode; inset?: boolean }) {
  return (
    <Menu.SubTrigger data-slot="context-menu-sub-trigger" className={cn(menuItemClass, "data-[state=open]:bg-surface-2", inset && "pl-9", className)} {...props}>
      {icon}
      <span className="min-w-0 flex-1 truncate">{children}</span>
      <ChevronRight className="ml-auto" />
    </Menu.SubTrigger>
  );
}

export function ContextMenuSubContent({ className, ...props }: ComponentProps<typeof Menu.SubContent>) {
  return (
    <Menu.Portal>
      <Menu.SubContent data-slot="context-menu-sub-content" collisionPadding={8} className={cn(contextContentClass, className)} {...props} />
    </Menu.Portal>
  );
}
