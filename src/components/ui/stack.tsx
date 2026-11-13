import type { ComponentProps } from "react";
import { Slot } from "radix-ui";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "./cn";

export const stackVariants = cva("grid min-w-0 content-start", {
  variants: {
    gap: { none: "gap-0", xs: "gap-1", sm: "gap-1.5", md: "gap-3", lg: "gap-5", xl: "gap-8" },
    align: { stretch: "", start: "justify-items-start", center: "justify-items-center", end: "justify-items-end" },
  },
  defaultVariants: { gap: "md", align: "stretch" },
});

export interface StackProps extends ComponentProps<"div">, VariantProps<typeof stackVariants> {
  asChild?: boolean;
}

/** Vertical rhythm: children stacked with a consistent gap. */
export function Stack({ gap, align, asChild, className, ...props }: StackProps) {
  const Comp = asChild ? Slot.Root : "div";
  return <Comp data-slot="stack" className={cn(stackVariants({ gap, align }), className)} {...props} />;
}
