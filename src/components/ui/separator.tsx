"use client";

import type { ComponentProps, ReactNode } from "react";
import { Separator as SeparatorPrimitive } from "radix-ui";
import { cn } from "./cn";

export interface SeparatorProps extends ComponentProps<typeof SeparatorPrimitive.Root> {
  /** Text in the middle of a horizontal rule ("or"). */
  label?: ReactNode;
}

/** A thin rule between content. Decorative by default. */
export function Separator({ className, orientation = "horizontal", decorative = true, label, ...props }: SeparatorProps) {
  if (label && orientation === "horizontal") {
    return (
      <div data-slot="separator" className={cn("flex items-center gap-3 text-caption font-semibold text-ink-3", className)}>
        <SeparatorPrimitive.Root decorative className="h-px flex-1 bg-line" />
        <span>{label}</span>
        <SeparatorPrimitive.Root decorative className="h-px flex-1 bg-line" />
      </div>
    );
  }
  return (
    <SeparatorPrimitive.Root
      data-slot="separator"
      decorative={decorative}
      orientation={orientation}
      className={cn("shrink-0 bg-line", orientation === "horizontal" ? "h-px w-full" : "w-px self-stretch", className)}
      {...props}
    />
  );
}
