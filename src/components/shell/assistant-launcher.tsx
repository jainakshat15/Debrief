"use client";

import { useState, type ReactNode } from "react";
import { Dialog as DialogPrimitive } from "radix-ui";
import { Sparkles, X } from "lucide-react";
import { cn } from "../ui/cn";
import { IconButton } from "../ui/icon-button";
import { useIsPhone } from "../ui/use-media-query";

export interface AssistantLauncherProps {
  /** Panel content (the assistant feature renders its conversation here). */
  children: ReactNode;
  /** Launcher button text. */
  label?: string;
  /** Panel heading and its sub line. */
  title?: string;
  subtitle?: string;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  className?: string;
}

/**
 * Floating assistant button (bottom right, above the phone tab bar) and the panel container.
 * Desktop: a 400px panel anchored above the button, page stays usable. Phone: a full-height sheet.
 */
export function AssistantLauncher({
  children,
  label = "Assistant",
  title = "Assistant",
  subtitle,
  open: openProp,
  defaultOpen = false,
  onOpenChange,
  className,
}: AssistantLauncherProps) {
  const [uncontrolled, setUncontrolled] = useState(defaultOpen);
  const open = openProp ?? uncontrolled;
  const setOpen = (next: boolean) => {
    if (openProp === undefined) setUncontrolled(next);
    onOpenChange?.(next);
  };
  const phone = useIsPhone();

  return (
    <DialogPrimitive.Root open={open} onOpenChange={setOpen} modal={phone}>
      <DialogPrimitive.Trigger
        data-slot="assistant-launcher"
        className={cn(
          "fixed right-[max(20px,env(safe-area-inset-right,0px))] bottom-[calc(20px+var(--mob-bottom)+env(safe-area-inset-bottom,0px))] z-(--z-fab)",
          "inline-flex h-12 items-center gap-2 rounded-full border border-accent bg-accent pr-[18px] pl-[15px] font-display text-[0.92rem] font-semibold text-accent-contrast shadow-md",
          "transition-[transform,background-color] duration-(--motion-fast) hover:-translate-y-px hover:bg-accent-hover focus-visible:focus-ring",
          "max-md:bottom-[calc(12px+var(--mob-bottom))] max-sm:size-12 max-sm:justify-center max-sm:p-0",
          open && "max-sm:hidden",
          className,
        )}
      >
        <Sparkles aria-hidden className="size-5" />
        <span className="max-sm:sr-only">{label}</span>
      </DialogPrimitive.Trigger>
      <DialogPrimitive.Portal>
        {phone && <DialogPrimitive.Overlay className="fixed inset-0 z-(--z-modal) bg-scrim data-[state=open]:animate-fade-in data-[state=closed]:animate-fade-out" />}
        <DialogPrimitive.Content
          data-slot="assistant-panel"
          onInteractOutside={(e) => {
            // Desktop: keep the panel open while the person works on the page.
            if (!phone) e.preventDefault();
          }}
          className={cn(
            "fixed z-(--z-modal) flex flex-col overflow-hidden border border-line bg-surface text-ink shadow-lg outline-none",
            phone
              ? "inset-x-0 bottom-0 h-[calc(100dvh-24px-env(safe-area-inset-top,0px))] rounded-t-xl data-[state=open]:animate-slide-in-bottom data-[state=closed]:animate-slide-out-bottom"
              : "right-[max(20px,env(safe-area-inset-right,0px))] bottom-[calc(80px+var(--mob-bottom)+env(safe-area-inset-bottom,0px))] h-[min(640px,calc(100dvh-170px-var(--mob-bottom)))] min-h-[320px] w-[400px] max-w-[calc(100vw-32px)] rounded-xl data-[state=open]:animate-pop-in data-[state=closed]:animate-pop-out",
          )}
        >
          <header className="flex items-center gap-2.5 border-b border-line py-3 pr-2.5 pl-3.5">
            <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-md bg-accent-soft text-accent-ink">
              <Sparkles className="size-[18px]" />
            </span>
            <div className="min-w-0 flex-1">
              <DialogPrimitive.Title className="font-display text-body font-bold">{title}</DialogPrimitive.Title>
              {subtitle ? (
                <DialogPrimitive.Description className="truncate text-caption text-ink-3">{subtitle}</DialogPrimitive.Description>
              ) : (
                <DialogPrimitive.Description className="sr-only">Ask questions or get help with your work.</DialogPrimitive.Description>
              )}
            </div>
            <DialogPrimitive.Close asChild>
              <IconButton label="Close assistant" icon={<X />} tooltip={false} />
            </DialogPrimitive.Close>
          </header>
          <div className="flex min-h-0 flex-1 flex-col bg-bg pb-safe">{children}</div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
