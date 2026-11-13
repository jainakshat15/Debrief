"use client";

import type { ComponentProps, ReactNode } from "react";
import { DropdownMenu as Menu } from "radix-ui";
import { Check, ChevronRight, Circle } from "lucide-react";
import { cn } from "./cn";

/** Shared look for DropdownMenu and ContextMenu. */
export const menuContentClass = cn(
  "z-(--z-popover) min-w-44 max-w-[calc(100vw-16px)] overflow-y-auto rounded-md border border-line bg-overlay p-1 text-ink shadow-md outline-none",
  "max-h-(--radix-dropdown-menu-content-available-height) data-[state=open]:animate-pop-in data-[state=closed]:animate-pop-out",
);
export const menuItemClass = cn(
  "relative flex min-h-8 cursor-pointer select-none items-center gap-2.5 rounded-sm px-2.5 py-1.5 text-[0.875rem] font-medium text-ink outline-none",
  "data-[highlighted]:bg-surface-2 data-[disabled]:pointer-events-none data-[disabled]:opacity-50",
  "max-md:min-h-10 [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-ink-3",
);
export const menuDangerClass = "text-danger data-[highlighted]:bg-danger-soft [&_svg]:text-danger";
export const menuLabelClass = "px-2.5 pb-1 pt-2 text-caption font-semibold uppercase tracking-[0.06em] text-ink-3";
export const menuSeparatorClass = "-mx-1 my-1 h-px bg-line";

export const DropdownMenu = Menu.Root;
export const DropdownMenuTrigger = Menu.Trigger;
export const DropdownMenuGroup = Menu.Group;
export const DropdownMenuSub = Menu.Sub;
export const DropdownMenuRadioGroup = Menu.RadioGroup;

export function DropdownMenuContent({ className, sideOffset = 6, align = "start", ...props }: ComponentProps<typeof Menu.Content>) {
  return (
    <Menu.Portal>
      <Menu.Content
        data-slot="dropdown-menu-content"
        sideOffset={sideOffset}
        align={align}
        collisionPadding={8}
        className={cn(menuContentClass, "origin-(--radix-dropdown-menu-content-transform-origin)", className)}
        {...props}
      />
    </Menu.Portal>
  );
}

export interface DropdownMenuItemProps extends ComponentProps<typeof Menu.Item> {
  icon?: ReactNode;
  shortcut?: string;
  /** Content at the end of the row that stays visible on phones (e.g. a check or badge). */
  trailing?: ReactNode;
  tone?: "default" | "danger";
  /** Indent to line up with items that have icons. */
  inset?: boolean;
}

export function DropdownMenuItem({ className, icon, shortcut, trailing, tone = "default", inset, children, asChild, ...props }: DropdownMenuItemProps) {
  const classes = cn(menuItemClass, tone === "danger" && menuDangerClass, inset && "pl-9", className);
  if (asChild) {
    // The child (e.g. a Link) is the item; it renders its own content.
    return (
      <Menu.Item data-slot="dropdown-menu-item" asChild className={classes} {...props}>
        {children}
      </Menu.Item>
    );
  }
  return (
    <Menu.Item
      data-slot="dropdown-menu-item"
      className={classes}
      {...props}
    >
      {icon}
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {shortcut && <DropdownMenuShortcut>{shortcut}</DropdownMenuShortcut>}
      {trailing && <span className="ml-auto inline-flex shrink-0 items-center">{trailing}</span>}
    </Menu.Item>
  );
}

export function DropdownMenuCheckboxItem({ className, children, ...props }: ComponentProps<typeof Menu.CheckboxItem>) {
  return (
    <Menu.CheckboxItem data-slot="dropdown-menu-checkbox-item" className={cn(menuItemClass, "pl-9", className)} {...props}>
      <span className="absolute left-2.5 grid size-4 place-items-center">
        <Menu.ItemIndicator>
          <Check className="text-accent-ink!" />
        </Menu.ItemIndicator>
      </span>
      {children}
    </Menu.CheckboxItem>
  );
}

export function DropdownMenuRadioItem({ className, children, ...props }: ComponentProps<typeof Menu.RadioItem>) {
  return (
    <Menu.RadioItem data-slot="dropdown-menu-radio-item" className={cn(menuItemClass, "pl-9", className)} {...props}>
      <span className="absolute left-2.5 grid size-4 place-items-center">
        <Menu.ItemIndicator>
          <Circle className="size-2! fill-current text-accent-ink!" />
        </Menu.ItemIndicator>
      </span>
      {children}
    </Menu.RadioItem>
  );
}

export function DropdownMenuLabel({ className, inset, ...props }: ComponentProps<typeof Menu.Label> & { inset?: boolean }) {
  return <Menu.Label data-slot="dropdown-menu-label" className={cn(menuLabelClass, inset && "pl-9", className)} {...props} />;
}

export function DropdownMenuSeparator({ className, ...props }: ComponentProps<typeof Menu.Separator>) {
  return <Menu.Separator data-slot="dropdown-menu-separator" className={cn(menuSeparatorClass, className)} {...props} />;
}

export function DropdownMenuShortcut({ className, ...props }: ComponentProps<"span">) {
  return <span data-slot="dropdown-menu-shortcut" className={cn("ml-auto pl-4 text-caption tracking-wide text-ink-3 max-md:hidden", className)} {...props} />;
}

export function DropdownMenuSubTrigger({ className, icon, inset, children, ...props }: ComponentProps<typeof Menu.SubTrigger> & { icon?: ReactNode; inset?: boolean }) {
  return (
    <Menu.SubTrigger
      data-slot="dropdown-menu-sub-trigger"
      className={cn(menuItemClass, "data-[state=open]:bg-surface-2", inset && "pl-9", className)}
      {...props}
    >
      {icon}
      <span className="min-w-0 flex-1 truncate">{children}</span>
      <ChevronRight className="ml-auto" />
    </Menu.SubTrigger>
  );
}

export function DropdownMenuSubContent({ className, ...props }: ComponentProps<typeof Menu.SubContent>) {
  return (
    <Menu.Portal>
      <Menu.SubContent data-slot="dropdown-menu-sub-content" collisionPadding={8} className={cn(menuContentClass, className)} {...props} />
    </Menu.Portal>
  );
}
