import { cn } from "../ui/cn";

/** The Debrief mark: three rising bars in the accent colour. */
export function BrandMark({ className }: { className?: string }) {
  return (
    <span aria-hidden data-slot="brand-mark" className={cn("inline-flex h-[18px] items-end gap-[2px]", className)}>
      <i className="block h-[9px] w-1 rounded-[2px] bg-accent" />
      <i className="block h-[18px] w-1 rounded-[2px] bg-accent" />
      <i className="block h-[13px] w-1 rounded-[2px] bg-accent opacity-60" />
    </span>
  );
}

/** Mark + wordmark. */
export function BrandLogo({ className, hideWordmark = false }: { className?: string; hideWordmark?: boolean }) {
  return (
    <span data-slot="brand-logo" className={cn("inline-flex items-center gap-2 font-display text-[1.15rem] font-bold tracking-[-0.02em] text-ink", className)}>
      <BrandMark />
      {hideWordmark ? <span className="sr-only">Debrief</span> : <span>Debrief</span>}
    </span>
  );
}
