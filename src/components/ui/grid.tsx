import type { ComponentProps, CSSProperties } from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "./cn";

export const gridVariants = cva("grid min-w-0", {
  variants: {
    cols: {
      1: "grid-cols-1",
      2: "grid-cols-2 max-md:grid-cols-1",
      3: "grid-cols-3 max-lg:grid-cols-2 max-sm:grid-cols-1",
      4: "grid-cols-4 max-lg:grid-cols-2 max-sm:grid-cols-1",
      /** Main + aside (1.55 : 1), one column under 900px. */
      main: "grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)] max-md:grid-cols-1",
      auto: "grid-cols-[repeat(auto-fill,minmax(min(var(--grid-min),100%),1fr))]",
    },
    gap: { sm: "gap-2", md: "gap-4", lg: "gap-5" },
    align: { start: "items-start", stretch: "items-stretch" },
  },
  defaultVariants: { cols: 2, gap: "lg", align: "start" },
});

export interface GridProps extends ComponentProps<"div">, VariantProps<typeof gridVariants> {
  /** Minimum item width for `cols="auto"` (default 260px). */
  minItemWidth?: string;
}

/** Responsive columns that collapse on smaller screens. */
export function Grid({ cols, gap, align, minItemWidth = "260px", className, style, ...props }: GridProps) {
  const merged = cols === "auto" ? ({ ...style, "--grid-min": minItemWidth } as CSSProperties) : style;
  return <div data-slot="grid" className={cn(gridVariants({ cols, gap, align }), className)} style={merged} {...props} />;
}
