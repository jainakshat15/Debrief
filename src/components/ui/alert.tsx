"use client";

import type { ReactNode } from "react";
import { CircleAlert, CircleCheck, Info, TriangleAlert, X } from "lucide-react";
import { cn } from "./cn";

export type AlertTone = "info" | "success" | "warning" | "danger";

const TONE: Record<AlertTone, { box: string; icon: string; Icon: typeof Info; word: string }> = {
  info: { box: "bg-info-soft border-info/30", icon: "text-info", Icon: Info, word: "Info" },
  success: { box: "bg-success-soft border-success/30", icon: "text-success", Icon: CircleCheck, word: "Success" },
  warning: { box: "bg-warning-soft border-warning/30", icon: "text-warning", Icon: TriangleAlert, word: "Warning" },
  danger: { box: "bg-danger-soft border-danger/30", icon: "text-danger", Icon: CircleAlert, word: "Error" },
};

export interface AlertProps {
  tone?: AlertTone;
  title?: ReactNode;
  children?: ReactNode;
  /** Buttons/links shown after the text (wrap under it on phones). */
  action?: ReactNode;
  /** Shows a dismiss button. */
  onDismiss?: () => void;
  dismissLabel?: string;
  icon?: ReactNode;
  className?: string;
}

function AlertBody({ tone = "info", title, children, action, onDismiss, dismissLabel = "Dismiss", icon, banner }: AlertProps & { banner?: boolean }) {
  const t = TONE[tone];
  return (
    <>
      <span aria-hidden className={cn("mt-px shrink-0 [&_svg]:size-[18px]", t.icon)}>
        {icon ?? <t.Icon />}
      </span>
      <div className={cn("flex min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-2", banner ? "justify-between" : "")}>
        <div className="grid min-w-0 flex-[1_1_220px] gap-0.5">
          <span className="sr-only">{t.word}: </span>
          {title && <p className="font-semibold text-ink">{title}</p>}
          {children && <div className="text-small text-ink-2">{children}</div>}
        </div>
        {action && <div className="flex max-w-full shrink-0 flex-wrap items-center gap-2">{action}</div>}
      </div>
      {onDismiss && (
        <button
          type="button"
          aria-label={dismissLabel}
          onClick={onDismiss}
          className="-m-1 grid size-7 shrink-0 place-items-center rounded-xs text-ink-3 hover:bg-surface/60 hover:text-ink focus-visible:focus-ring max-md:size-10 max-md:-m-2"
        >
          <X aria-hidden className="size-4" />
        </button>
      )}
    </>
  );
}

/** An inline message about the page or a section. Danger alerts are announced immediately. */
export function Alert({ className, ...props }: AlertProps) {
  const tone = props.tone ?? "info";
  return (
    <div
      data-slot="alert"
      data-tone={tone}
      role={tone === "danger" ? "alert" : "status"}
      className={cn("flex items-start gap-3 rounded-md border px-4 py-3", TONE[tone].box, className)}
    >
      <AlertBody {...props} />
    </div>
  );
}

/** Full-width strip at the top of a page or the app (billing, outage, "trial ends in 3 days"). */
export function Banner({ className, ...props }: AlertProps) {
  const tone = props.tone ?? "info";
  return (
    <div
      data-slot="banner"
      data-tone={tone}
      role={tone === "danger" ? "alert" : "status"}
      className={cn("flex w-full items-start gap-3 border-b px-(--gutter) py-2.5", TONE[tone].box, "border-x-0 border-t-0", className)}
    >
      <AlertBody {...props} banner />
    </div>
  );
}
