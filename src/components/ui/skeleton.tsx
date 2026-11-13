import type { ComponentProps, ReactNode } from "react";
import { cn } from "./cn";

/** A placeholder block. Decorative: wrap groups in a loading region (the presets do this). */
export function Skeleton({ className, ...props }: ComponentProps<"div">) {
  return <div data-slot="skeleton" aria-hidden className={cn("animate-shimmer rounded-sm bg-surface-2", className)} {...props} />;
}

/** Announces loading once for a group of skeletons. */
export function SkeletonRegion({ label = "Loading", className, children }: { label?: string; className?: string; children: ReactNode }) {
  return (
    <div data-slot="skeleton-region" role="status" aria-busy="true" aria-live="polite" className={className}>
      <span className="sr-only">{label}</span>
      {children}
    </div>
  );
}

export function SkeletonText({ lines = 3, className }: { lines?: number; className?: string }) {
  return (
    <div className={cn("grid gap-2", className)} aria-hidden>
      {Array.from({ length: lines }, (_, i) => (
        <Skeleton key={i} className={cn("h-3.5", i === lines - 1 && lines > 1 ? "w-3/5" : "w-full")} />
      ))}
    </div>
  );
}

export function SkeletonList({ rows = 4, className, label }: { rows?: number; className?: string; label?: string }) {
  return (
    <SkeletonRegion label={label} className={cn("grid gap-4", className)}>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-3">
          <Skeleton className="size-9 shrink-0 rounded-full" />
          <div className="grid flex-1 gap-2">
            <Skeleton className="h-3.5 w-2/5" />
            <Skeleton className="h-3 w-4/5" />
          </div>
        </div>
      ))}
    </SkeletonRegion>
  );
}

export function SkeletonTable({ rows = 5, cols = 4, className, label }: { rows?: number; cols?: number; className?: string; label?: string }) {
  return (
    <SkeletonRegion label={label} className={cn("overflow-hidden rounded-md border border-line bg-surface", className)}>
      <div className="flex gap-4 border-b border-line bg-surface-2 px-4 py-3">
        {Array.from({ length: cols }, (_, c) => (
          <Skeleton key={c} className="h-3 flex-1 bg-line" />
        ))}
      </div>
      {Array.from({ length: rows }, (_, r) => (
        <div key={r} className="flex gap-4 border-b border-line px-4 py-3.5 last:border-b-0">
          {Array.from({ length: cols }, (_, c) => (
            <Skeleton key={c} className={cn("h-3.5 flex-1", c === 0 && "flex-[2]")} />
          ))}
        </div>
      ))}
    </SkeletonRegion>
  );
}

export function SkeletonCard({ className, label }: { className?: string; label?: string }) {
  return (
    <SkeletonRegion label={label} className={cn("grid gap-4 rounded-md border border-line bg-surface p-5", className)}>
      <div className="grid gap-2">
        <Skeleton className="h-4 w-2/5" />
        <Skeleton className="h-3 w-3/5" />
      </div>
      <SkeletonText lines={3} />
    </SkeletonRegion>
  );
}

/** Whole-page placeholder for loading.tsx: header, KPI row and two panels. */
export function SkeletonPage({ className, label = "Loading page" }: { className?: string; label?: string }) {
  return (
    <SkeletonRegion label={label} className={cn("mx-auto grid w-full max-w-(--page-max) gap-6", className)}>
      <div className="grid gap-2">
        <Skeleton className="h-3 w-28" />
        <Skeleton className="h-7 w-64 max-w-full" />
        <Skeleton className="h-3.5 w-80 max-w-full" />
      </div>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(190px,1fr))] gap-3.5 max-sm:grid-cols-2">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-24 rounded-md" />
        ))}
      </div>
      <div className="grid grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)] gap-5 max-md:grid-cols-1">
        <Skeleton className="h-72 rounded-md" />
        <Skeleton className="h-72 rounded-md" />
      </div>
    </SkeletonRegion>
  );
}
