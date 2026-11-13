import type { ReactNode } from "react";
import { cn } from "@/components/ui/cn";

/** A gallery section (one per component group). `id` is used for the in-page nav. */
export function DemoSection({ id, title, description, children }: { id: string; title: string; description?: string; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="grid scroll-mt-32 gap-5">
      <header className="grid gap-1 border-b border-line pb-3">
        <h2 id={`${id}-title`} className="text-h2">
          {title}
        </h2>
        {description && <p className="text-small text-ink-2">{description}</p>}
      </header>
      <div className="grid gap-5">{children}</div>
    </section>
  );
}

/** One component demo: a title, optional note and the live examples. */
export function Demo({ title, note, children, className }: { title: string; note?: string; children: ReactNode; className?: string }) {
  return (
    <div data-demo={title} className="grid min-w-0 gap-3 rounded-md border border-line bg-surface p-4 max-sm:p-3">
      <div className="grid gap-0.5">
        <h3 className="text-h4">{title}</h3>
        {note && <p className="text-caption text-ink-3">{note}</p>}
      </div>
      <div className={cn("flex min-w-0 flex-wrap content-start items-start gap-3", className)}>{children}</div>
    </div>
  );
}
