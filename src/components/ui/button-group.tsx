import type { ComponentProps } from "react";
import { cn } from "./cn";

export interface ButtonGroupProps extends ComponentProps<"div"> {
  /** Accessible name of the group, e.g. "Text formatting". */
  "aria-label": string;
  orientation?: "horizontal" | "vertical";
  /** `attached` joins borders (toolbar look); `spaced` keeps a small gap. */
  variant?: "attached" | "spaced";
}

/** Related buttons shown together (e.g. Previous / Next, split actions). */
export function ButtonGroup({ className, orientation = "horizontal", variant = "attached", ...props }: ButtonGroupProps) {
  return (
    <div
      role="group"
      data-slot="button-group"
      data-orientation={orientation}
      className={cn(
        "inline-flex max-w-full",
        orientation === "vertical" ? "flex-col" : "flex-row",
        variant === "spaced" && "flex-wrap gap-2",
        variant === "attached" &&
          orientation === "horizontal" &&
          "[&>*]:rounded-none [&>*:first-child]:rounded-l-sm [&>*:last-child]:rounded-r-sm [&>*:not(:first-child)]:-ml-px [&>*:focus-visible]:z-[1]",
        variant === "attached" &&
          orientation === "vertical" &&
          "[&>*]:rounded-none [&>*:first-child]:rounded-t-sm [&>*:last-child]:rounded-b-sm [&>*:not(:first-child)]:-mt-px [&>*:focus-visible]:z-[1]",
        className,
      )}
      {...props}
    />
  );
}
