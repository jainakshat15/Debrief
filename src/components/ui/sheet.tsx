"use client";

import type { ComponentProps } from "react";
import { Dialog as DialogPrimitive } from "radix-ui";
import { cva, type VariantProps } from "class-variance-authority";
import { X } from "lucide-react";
import { cn } from "./cn";
import { IconButton } from "./icon-button";

export const Sheet = DialogPrimitive.Root;
export const SheetTrigger = DialogPrimitive.Trigger;
export const SheetClose = DialogPrimitive.Close;

const sheetVariants = cva("fixed z-(--z-modal) flex flex-col bg-overlay text-ink shadow-lg outline-none", {
  variants: {
    side: {
      right: [
        "inset-y-0 right-0 h-dvh w-full border-l border-line",
        "data-[state=open]:animate-slide-in-right data-[state=closed]:animate-slide-out-right",
        "pt-[env(safe-area-inset-top,0px)]",
      ],
      left: [
        "inset-y-0 left-0 h-dvh w-full border-r border-line",
        "data-[state=open]:animate-slide-in-left data-[state=closed]:animate-slide-out-left",
        "pt-[env(safe-area-inset-top,0px)]",
      ],
      bottom: [
        "inset-x-0 bottom-0 max-h-[calc(100dvh-48px-env(safe-area-inset-top,0px))] rounded-t-xl border-t border-line",
        "data-[state=open]:animate-slide-in-bottom data-[state=closed]:animate-slide-out-bottom",
        "sm:left-1/2 sm:right-auto sm:w-[min(560px,100%)] sm:-translate-x-1/2",
      ],
    },
    size: { sm: "", md: "", lg: "" },
  },
  compoundVariants: [
    { side: ["right", "left"], size: "sm", className: "sm:max-w-[360px]" },
    { side: ["right", "left"], size: "md", className: "sm:max-w-[480px]" },
    { side: ["right", "left"], size: "lg", className: "sm:max-w-[720px]" },
  ],
  defaultVariants: { side: "right", size: "md" },
});

export interface SheetContentProps extends ComponentProps<typeof DialogPrimitive.Content>, VariantProps<typeof sheetVariants> {
  showClose?: boolean;
  closeLabel?: string;
}

/**
 * Side panel or bottom sheet (Radix Dialog: focus trap, Escape, scroll lock). Side sheets fill the screen on
 * phones. Always include a SheetTitle.
 */
export function SheetContent({ side, size, showClose = true, closeLabel = "Close", className, children, ...props }: SheetContentProps) {
  const isBottom = side === "bottom";
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay
        data-slot="sheet-overlay"
        className="fixed inset-0 z-(--z-modal) bg-scrim data-[state=open]:animate-fade-in data-[state=closed]:animate-fade-out"
      />
      <DialogPrimitive.Content data-slot="sheet-content" data-side={side ?? "right"} className={cn(sheetVariants({ side, size }), className)} {...props}>
        {isBottom && <div aria-hidden className="mx-auto mt-2 h-1 w-10 shrink-0 rounded-full bg-line-strong" />}
        {children}
        {showClose && (
          <DialogPrimitive.Close asChild>
            <IconButton
              label={closeLabel}
              tooltip={false}
              icon={<X />}
              className={cn("absolute right-2", isBottom ? "top-3" : "top-[calc(8px+env(safe-area-inset-top,0px))]")}
            />
          </DialogPrimitive.Close>
        )}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}

export function SheetHeader({ className, ...props }: ComponentProps<"div">) {
  return <div data-slot="sheet-header" className={cn("grid shrink-0 gap-1 px-5 pb-3 pr-14 pt-4 max-sm:px-4", className)} {...props} />;
}

export function SheetTitle({ className, ...props }: ComponentProps<typeof DialogPrimitive.Title>) {
  return <DialogPrimitive.Title data-slot="sheet-title" className={cn("font-display text-h3", className)} {...props} />;
}

export function SheetDescription({ className, ...props }: ComponentProps<typeof DialogPrimitive.Description>) {
  return <DialogPrimitive.Description data-slot="sheet-description" className={cn("text-small text-ink-2", className)} {...props} />;
}

export function SheetBody({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="sheet-body"
      className={cn(
        "grid min-h-0 flex-1 content-start gap-4 overflow-y-auto overscroll-contain px-5 pb-[calc(20px+env(safe-area-inset-bottom,0px))] pt-1",
        "max-sm:px-[max(16px,env(safe-area-inset-left,0px))]",
        className,
      )}
      {...props}
    />
  );
}

export function SheetFooter({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="sheet-footer"
      className={cn(
        "flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-line px-5 py-3 pb-[calc(12px+env(safe-area-inset-bottom,0px))]",
        "max-sm:px-4 max-sm:[&>*]:flex-1",
        className,
      )}
      {...props}
    />
  );
}
