"use client";

import type { ComponentProps } from "react";
import { Dialog as DialogPrimitive } from "radix-ui";
import { cva, type VariantProps } from "class-variance-authority";
import { X } from "lucide-react";
import { cn } from "./cn";
import { IconButton } from "./icon-button";

export const Dialog = DialogPrimitive.Root;
export const DialogTrigger = DialogPrimitive.Trigger;
export const DialogClose = DialogPrimitive.Close;
export const DialogPortal = DialogPrimitive.Portal;

export function DialogOverlay({ className, ...props }: ComponentProps<typeof DialogPrimitive.Overlay>) {
  return (
    <DialogPrimitive.Overlay
      data-slot="dialog-overlay"
      className={cn(
        "fixed inset-0 z-(--z-modal) bg-scrim data-[state=open]:animate-fade-in data-[state=closed]:animate-fade-out",
        className,
      )}
      {...props}
    />
  );
}

const dialogContentVariants = cva(
  [
    "fixed z-(--z-modal) flex flex-col bg-overlay text-ink outline-none",
    // desktop / tablet: centered card
    "sm:left-1/2 sm:top-1/2 sm:max-h-[calc(100dvh-48px)] sm:w-[calc(100vw-32px)] sm:-translate-x-1/2 sm:-translate-y-1/2",
    "sm:rounded-lg sm:border sm:border-line sm:shadow-lg",
    "data-[state=open]:animate-pop-in data-[state=closed]:animate-pop-out",
    // phone: full-screen sheet
    "max-sm:inset-0 max-sm:h-dvh max-sm:w-full max-sm:pt-[env(safe-area-inset-top,0px)]",
  ],
  {
    variants: {
      size: {
        sm: "sm:max-w-[420px]",
        md: "sm:max-w-[560px]",
        lg: "sm:max-w-[760px]",
        xl: "sm:max-w-[1000px]",
      },
    },
    defaultVariants: { size: "md" },
  },
);

export interface DialogContentProps
  extends ComponentProps<typeof DialogPrimitive.Content>,
    VariantProps<typeof dialogContentVariants> {
  /** Show the × button in the top corner (default true). */
  showClose?: boolean;
  closeLabel?: string;
}

/**
 * Modal dialog. A centered card on desktop, a full-screen sheet on phones (sticky header and footer).
 * Always include a DialogTitle (use `className="sr-only"` if it must be hidden).
 */
export function DialogContent({
  className,
  size,
  showClose = true,
  closeLabel = "Close",
  children,
  ...props
}: DialogContentProps) {
  return (
    <DialogPrimitive.Portal>
      <DialogOverlay />
      <DialogPrimitive.Content data-slot="dialog-content" className={cn(dialogContentVariants({ size }), className)} {...props}>
        {children}
        {showClose && (
          <DialogPrimitive.Close asChild>
            <IconButton
              label={closeLabel}
              tooltip={false}
              icon={<X />}
              className="absolute right-2 top-2 max-sm:top-[calc(8px+env(safe-area-inset-top,0px))]"
            />
          </DialogPrimitive.Close>
        )}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}

export function DialogHeader({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-header"
      className={cn(
        "grid shrink-0 gap-1 border-b border-line px-5 pb-4 pr-14 pt-5",
        "max-sm:min-h-14 max-sm:px-4 max-sm:py-3 max-sm:pr-14 max-sm:content-center",
        className,
      )}
      {...props}
    />
  );
}

export function DialogTitle({ className, ...props }: ComponentProps<typeof DialogPrimitive.Title>) {
  return <DialogPrimitive.Title data-slot="dialog-title" className={cn("font-display text-h3", className)} {...props} />;
}

export function DialogDescription({ className, ...props }: ComponentProps<typeof DialogPrimitive.Description>) {
  return <DialogPrimitive.Description data-slot="dialog-description" className={cn("text-small text-ink-2", className)} {...props} />;
}

export function DialogBody({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-body"
      className={cn(
        "grid min-h-0 flex-1 content-start gap-4 overflow-y-auto overscroll-contain px-5 py-5",
        "max-sm:px-[max(16px,env(safe-area-inset-left,0px))] max-sm:pb-6 max-sm:pt-4",
        className,
      )}
      {...props}
    />
  );
}

export function DialogFooter({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn(
        "flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-line bg-overlay px-5 py-3.5 sm:rounded-b-lg",
        "max-sm:px-4 max-sm:pb-[calc(10px+env(safe-area-inset-bottom,0px))] max-sm:pt-2.5 max-sm:[&>*]:flex-1",
        className,
      )}
      {...props}
    />
  );
}
