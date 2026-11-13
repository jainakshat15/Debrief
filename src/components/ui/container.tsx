import type { ComponentProps } from "react";
import { cn } from "./cn";

const SIZE = {
  sm: "max-w-xl",
  md: "max-w-3xl",
  lg: "max-w-(--page-max)",
  full: "max-w-none",
} as const;

/** Centred, gutter-padded wrapper for pages outside the app shell (auth, marketing, onboarding). */
export function Container({ size = "lg", className, ...props }: ComponentProps<"div"> & { size?: keyof typeof SIZE }) {
  return <div data-slot="container" className={cn("mx-auto w-full min-w-0 px-(--gutter)", SIZE[size], className)} {...props} />;
}
