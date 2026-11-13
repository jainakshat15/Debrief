import type { ComponentProps } from "react";
import { cn } from "./cn";

/** The page column inside the app shell: centred, max width `--page-max`, consistent vertical rhythm. */
export function Page({ className, width = "default", ...props }: ComponentProps<"div"> & { width?: "default" | "narrow" | "wide" | "full" }) {
  return (
    <div
      data-slot="page"
      className={cn(
        "mx-auto grid w-full min-w-0 content-start gap-[22px] max-sm:gap-4",
        width === "default" && "max-w-(--page-max)",
        width === "narrow" && "max-w-3xl",
        width === "wide" && "max-w-[1440px]",
        className,
      )}
      {...props}
    />
  );
}
