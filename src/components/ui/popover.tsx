"use client";

import type { ComponentProps } from "react";
import { Popover as PopoverPrimitive } from "radix-ui";
import { cn } from "./cn";

export const Popover = PopoverPrimitive.Root;
export const PopoverTrigger = PopoverPrimitive.Trigger;
export const PopoverAnchor = PopoverPrimitive.Anchor;
export const PopoverClose = PopoverPrimitive.Close;

export const popoverSurface =
  "rounded-md border border-line bg-overlay text-ink shadow-md outline-none data-[state=open]:animate-pop-in data-[state=closed]:animate-pop-out";

export interface PopoverContentProps extends ComponentProps<typeof PopoverPrimitive.Content> {
  /** Render in place instead of a portal (rarely needed). */
  inline?: boolean;
}

export function PopoverContent({ className, sideOffset = 6, align = "center", inline = false, ...props }: PopoverContentProps) {
  const content = (
    <PopoverPrimitive.Content
      data-slot="popover-content"
      sideOffset={sideOffset}
      align={align}
      collisionPadding={8}
      className={cn(
        popoverSurface,
        "z-(--z-popover) w-72 max-w-[calc(100vw-16px)] p-4 origin-(--radix-popover-content-transform-origin)",
        className,
      )}
      {...props}
    />
  );
  return inline ? content : <PopoverPrimitive.Portal>{content}</PopoverPrimitive.Portal>;
}
