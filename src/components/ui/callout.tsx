import type { ReactNode } from "react";
import { Lightbulb, Info, Sparkles, TriangleAlert, NotebookPen } from "lucide-react";
import { cn } from "./cn";

export type CalloutTone = "tip" | "note" | "ai" | "warning" | "neutral";

const TONE: Record<CalloutTone, { box: string; icon: string; Icon: typeof Info }> = {
  tip: { box: "bg-accent-soft", icon: "text-accent-ink", Icon: Lightbulb },
  note: { box: "bg-info-soft", icon: "text-info", Icon: NotebookPen },
  ai: { box: "bg-accent-soft", icon: "text-accent-ink", Icon: Sparkles },
  warning: { box: "bg-warning-soft", icon: "text-warning", Icon: TriangleAlert },
  neutral: { box: "bg-surface-2", icon: "text-ink-3", Icon: Info },
};

export interface CalloutProps {
  tone?: CalloutTone;
  title?: ReactNode;
  children: ReactNode;
  icon?: ReactNode;
  className?: string;
}

/** A soft, tinted box for tips, notes and "how this works" asides. Not for errors (use Alert). */
export function Callout({ tone = "tip", title, children, icon, className }: CalloutProps) {
  const t = TONE[tone];
  return (
    <aside data-slot="callout" data-tone={tone} className={cn("flex items-start gap-3 rounded-md px-4 py-3", t.box, className)}>
      <span aria-hidden className={cn("mt-px shrink-0 [&_svg]:size-[18px]", t.icon)}>
        {icon ?? <t.Icon />}
      </span>
      <div className="grid min-w-0 gap-0.5">
        {title && <p className="font-semibold text-ink">{title}</p>}
        <div className="text-small text-ink-2">{children}</div>
      </div>
    </aside>
  );
}
