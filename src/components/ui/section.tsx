import { useId, type ComponentProps, type ReactNode } from "react";
import { cn } from "./cn";
import { InfoTip } from "./info-tip";

export interface SectionProps extends Omit<ComponentProps<"section">, "title"> {
  title?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  info?: ReactNode;
  /** Heading level (default h2). */
  titleAs?: "h2" | "h3";
}

/** A titled region of a page. Labelled by its heading for screen-reader navigation. */
export function Section({ title, description, actions, info, titleAs: Title = "h2", className, children, ...props }: SectionProps) {
  const id = useId();
  return (
    <section data-slot="section" aria-labelledby={title ? id : undefined} className={cn("grid min-w-0 gap-4", className)} {...props}>
      {(title || actions) && (
        <div className="flex flex-wrap items-end justify-between gap-x-3 gap-y-2">
          <div className="grid min-w-0 flex-[1_1_240px] gap-0.5">
            {title && (
              <Title id={id} className={cn("flex items-center gap-1.5 font-display text-ink", Title === "h2" ? "text-h2" : "text-h3")}>
                <span className="min-w-0">{title}</span>
                {info && <InfoTip label={typeof title === "string" ? `About ${title}` : undefined}>{info}</InfoTip>}
              </Title>
            )}
            {description && <p className="text-small text-ink-2">{description}</p>}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
      )}
      {children}
    </section>
  );
}
