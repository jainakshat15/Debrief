import type { ComponentProps } from "react";
import { Slot } from "radix-ui";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "./cn";

export const clusterVariants = cva("flex min-w-0", {
  variants: {
    gap: { none: "gap-0", xs: "gap-1", sm: "gap-1.5", md: "gap-3", lg: "gap-5" },
    justify: { start: "justify-start", center: "justify-center", end: "justify-end", between: "justify-between" },
    align: { start: "items-start", center: "items-center", end: "items-end", baseline: "items-baseline", stretch: "items-stretch" },
    wrap: { true: "flex-wrap", false: "flex-nowrap" },
  },
  defaultVariants: { gap: "md", justify: "start", align: "center", wrap: true },
});

export interface ClusterProps extends ComponentProps<"div">, VariantProps<typeof clusterVariants> {
  asChild?: boolean;
}

/** A horizontal row that wraps (buttons, badges, toolbar items). */
export function Cluster({ gap, justify, align, wrap, asChild, className, ...props }: ClusterProps) {
  const Comp = asChild ? Slot.Root : "div";
  return <Comp data-slot="cluster" className={cn(clusterVariants({ gap, justify, align, wrap }), className)} {...props} />;
}
