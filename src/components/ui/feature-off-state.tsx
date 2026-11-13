import type { ReactNode } from "react";
import { PowerOff } from "lucide-react";
import { cn } from "./cn";

export interface FeatureOffStateProps {
  /** The feature's display name ("Quizzes"). */
  feature?: string;
  /** Override the explanation. */
  description?: ReactNode;
  /** e.g. a link to the teacher's feature settings. Omit for students (they can't turn it on). */
  action?: ReactNode;
  titleAs?: "h1" | "h2" | "h3";
  className?: string;
}

/** Rendered when a FEATURE_DISABLED error reaches a page: "This feature isn't turned on". */
export function FeatureOffState({ feature, description, action, titleAs: Title = "h2", className }: FeatureOffStateProps) {
  return (
    <div
      data-slot="feature-off-state"
      className={cn("mx-auto grid w-full max-w-md justify-items-center gap-3 px-4 py-12 text-center max-sm:py-8", className)}
    >
      <span aria-hidden className="grid size-14 place-items-center rounded-full bg-surface-2 text-ink-3 [&_svg]:size-6">
        <PowerOff />
      </span>
      <div className="grid gap-1">
        <Title className="font-display text-h3 text-ink">
          {feature ? `${feature} isn't turned on` : "This feature isn't turned on"}
        </Title>
        <p className="text-small text-pretty text-ink-2">
          {description ??
            (action
              ? "Turn it on in your feature settings to use it here. Your data is kept while it's off."
              : "Ask your teacher or institute if you need it.")}
        </p>
      </div>
      {action && <div className="mt-1 flex flex-wrap justify-center gap-2">{action}</div>}
    </div>
  );
}
