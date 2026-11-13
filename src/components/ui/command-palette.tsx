"use client";

import { useEffect, useRef, useSyncExternalStore, type ComponentProps, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Command } from "cmdk";
import { Dialog as DialogPrimitive } from "radix-ui";
import { Search } from "lucide-react";
import { cn } from "./cn";

export interface CommandItem {
  id: string;
  label: string;
  description?: string;
  icon?: ReactNode;
  /** Extra words that should match this item. */
  keywords?: string[];
  shortcut?: string;
  /** Navigate here when chosen. */
  href?: string;
  onSelect?: () => void;
  disabled?: boolean;
}

export interface CommandGroup {
  id: string;
  label?: string;
  items: CommandItem[];
}

export interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  groups: CommandGroup[];
  placeholder?: string;
  emptyMessage?: ReactNode;
  /** Toggle with ⌘K / Ctrl+K (default true). Only mount one palette with a hotkey. */
  hotkey?: boolean;
  /** Accessible title of the dialog. */
  title?: string;
}

/** Listen for ⌘K / Ctrl+K anywhere on the page. */
export function useCommandPaletteHotkey(onToggle: () => void, enabled = true): void {
  const ref = useRef(onToggle);
  useEffect(() => {
    ref.current = onToggle;
  });
  useEffect(() => {
    if (!enabled) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() === "k" && (event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey) {
        event.preventDefault();
        ref.current();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [enabled]);
}

const noopSubscribe = () => () => {};
/** "⌘" on Apple platforms, "Ctrl" elsewhere (server/hydration: "Ctrl"). */
export function useModifierKeyLabel(): string {
  return useSyncExternalStore(
    noopSubscribe,
    () => (/Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent) ? "⌘" : "Ctrl"),
    () => "Ctrl",
  );
}

/** Search across pages and actions. Items are passed in; the palette only filters, navigates and calls back. */
export function CommandPalette({
  open,
  onOpenChange,
  groups,
  placeholder = "Search pages and actions…",
  emptyMessage = "Nothing matches that. Try another word.",
  hotkey = true,
  title = "Search",
}: CommandPaletteProps) {
  const router = useRouter();
  useCommandPaletteHotkey(() => onOpenChange(!open), hotkey);

  const choose = (item: CommandItem) => {
    onOpenChange(false);
    if (item.href) router.push(item.href);
    item.onSelect?.();
  };

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-(--z-modal) bg-scrim data-[state=open]:animate-fade-in data-[state=closed]:animate-fade-out" />
        <DialogPrimitive.Content
          data-slot="command-palette"
          aria-describedby={undefined}
          className={cn(
            "fixed left-1/2 top-[12vh] z-(--z-modal) w-[calc(100vw-32px)] max-w-[600px] -translate-x-1/2 overflow-hidden rounded-lg border border-line bg-overlay text-ink shadow-lg outline-none",
            "data-[state=open]:animate-pop-in data-[state=closed]:animate-pop-out",
            "max-sm:inset-0 max-sm:top-0 max-sm:h-dvh max-sm:w-full max-sm:max-w-none max-sm:translate-x-0 max-sm:rounded-none max-sm:border-0 max-sm:pt-[env(safe-area-inset-top,0px)]",
          )}
        >
          <DialogPrimitive.Title className="sr-only">{title}</DialogPrimitive.Title>
          <Command label={title} loop className="flex h-full max-h-[min(520px,76vh)] flex-col max-sm:max-h-none">
            <div className="flex items-center gap-2 border-b border-line px-4">
              <Search aria-hidden className="size-4 shrink-0 text-ink-3" />
              <Command.Input
                placeholder={placeholder}
                className="h-12 min-w-0 flex-1 bg-transparent text-body text-ink outline-none placeholder:text-ink-3 max-sm:h-14"
              />
              <DialogPrimitive.Close className="rounded-xs px-1.5 py-0.5 text-caption font-semibold text-ink-3 hover:text-ink focus-visible:focus-ring max-sm:text-small">
                <span className="max-sm:hidden">Esc</span>
                <span className="sm:hidden">Close</span>
              </DialogPrimitive.Close>
            </div>
            <Command.List className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-1.5 pb-[calc(6px+env(safe-area-inset-bottom,0px))]">
              <Command.Empty className="px-3 py-8 text-center text-small text-ink-3">{emptyMessage}</Command.Empty>
              {groups.map((group) => (
                <Command.Group
                  key={group.id}
                  heading={group.label}
                  className="[&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:pt-2.5 [&_[cmdk-group-heading]]:text-caption [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-[0.06em] [&_[cmdk-group-heading]]:text-ink-3"
                >
                  {group.items.map((item) => (
                    <Command.Item
                      key={item.id}
                      value={`${group.id}:${item.id} ${item.label}`}
                      keywords={[item.label, ...(item.description ? [item.description] : []), ...(item.keywords ?? [])]}
                      disabled={item.disabled}
                      onSelect={() => choose(item)}
                      className={cn(
                        "flex min-h-10 cursor-pointer select-none items-center gap-3 rounded-sm px-2.5 py-2 text-[0.875rem] outline-none",
                        "data-[selected=true]:bg-accent-soft data-[selected=true]:text-accent-ink data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-50",
                        "[&_svg]:size-4 [&_svg]:shrink-0 max-md:min-h-11",
                      )}
                    >
                      {item.icon && <span className="grid size-5 place-items-center text-ink-3">{item.icon}</span>}
                      <span className="grid min-w-0 flex-1">
                        <span className="truncate font-medium">{item.label}</span>
                        {item.description && <span className="truncate text-caption text-ink-3">{item.description}</span>}
                      </span>
                      {item.shortcut && <kbd className="font-sans text-caption text-ink-3 max-md:hidden">{item.shortcut}</kbd>}
                    </Command.Item>
                  ))}
                </Command.Group>
              ))}
            </Command.List>
          </Command>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

export interface CommandPaletteTriggerProps extends Omit<ComponentProps<"button">, "children"> {
  label?: string;
}

/** A search-field-looking button that opens the palette; shows the ⌘K hint and collapses to an icon on phones. */
export function CommandPaletteTrigger({ label = "Search", className, ...props }: CommandPaletteTriggerProps) {
  const mod = useModifierKeyLabel();
  return (
    <button
      type="button"
      data-slot="command-palette-trigger"
      aria-label={label}
      aria-keyshortcuts="Meta+K Control+K"
      className={cn(
        "inline-flex h-(--control-h) items-center gap-2 rounded-sm border border-line bg-surface-2 px-3 text-small text-ink-3 transition-colors",
        "hover:border-line-strong hover:text-ink-2 focus-visible:focus-ring",
        "max-sm:w-(--control-h) max-sm:justify-center max-sm:border-transparent max-sm:bg-transparent max-sm:px-0 max-sm:text-ink-2",
        className,
      )}
      {...props}
    >
      <Search aria-hidden className="size-4 shrink-0" />
      <span className="flex-1 truncate text-left max-sm:sr-only">{label}…</span>
      <kbd
        aria-hidden
        suppressHydrationWarning
        className="rounded-xs border border-line bg-surface px-1.5 font-sans text-caption font-semibold text-ink-3 max-sm:hidden"
      >
        {mod} K
      </kbd>
    </button>
  );
}
