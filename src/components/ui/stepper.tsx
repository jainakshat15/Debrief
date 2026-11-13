"use client";

import type { ComponentProps } from "react";
import { Check } from "lucide-react";
import { cn } from "./cn";

export interface StepperStep {
  id: string;
  label: string;
  description?: string;
}

export interface StepperProps extends Omit<ComponentProps<"nav">, "children"> {
  steps: StepperStep[];
  /** 0-based index of the current step. */
  current: number;
  orientation?: "horizontal" | "vertical";
  /** Lets people go back to a completed step. Future steps are never clickable. */
  onStepClick?: (index: number) => void;
  label?: string;
}

/** Progress through a multi-step flow (onboarding, setup). Horizontal collapses to "Step 2 of 4" on phones. */
export function Stepper({ steps, current, orientation = "horizontal", onStepClick, label = "Progress", className, ...props }: StepperProps) {
  const vertical = orientation === "vertical";
  const active = steps[current];
  return (
    <nav data-slot="stepper" data-orientation={orientation} aria-label={label} className={cn("min-w-0", className)} {...props}>
      {!vertical && active && (
        <div className="grid gap-2 sm:hidden">
          <p className="text-small text-ink-3">
            Step {current + 1} of {steps.length}
            <span className="text-ink-2"> · </span>
            <span className="font-semibold text-ink">{active.label}</span>
          </p>
          <div className="flex gap-1" aria-hidden>
            {steps.map((s, i) => (
              <span key={s.id} className={cn("h-1 flex-1 rounded-full", i <= current ? "bg-accent" : "bg-line")} />
            ))}
          </div>
        </div>
      )}
      <ol className={cn(vertical ? "grid gap-0" : "flex items-start gap-2 max-sm:hidden")}>
        {steps.map((step, i) => {
          const state = i < current ? "complete" : i === current ? "current" : "upcoming";
          const clickable = state === "complete" && !!onStepClick;
          const marker = (
            <span
              aria-hidden
              className={cn(
                "grid size-7 shrink-0 place-items-center rounded-full border-2 text-caption font-bold tabular transition-colors",
                state === "complete" && "border-accent bg-accent text-accent-contrast",
                state === "current" && "border-accent bg-surface text-accent-ink",
                state === "upcoming" && "border-line-strong bg-surface text-ink-3",
              )}
            >
              {state === "complete" ? <Check className="size-3.5" strokeWidth={3} /> : i + 1}
            </span>
          );
          const text = (
            <span className="grid min-w-0 gap-0.5 text-left">
              <span className={cn("text-small font-semibold", state === "upcoming" ? "text-ink-3" : "text-ink")}>{step.label}</span>
              {step.description && <span className="text-caption text-ink-3">{step.description}</span>}
              <span className="sr-only">{state === "complete" ? "(completed)" : state === "upcoming" ? "(not started)" : ""}</span>
            </span>
          );
          const body = clickable ? (
            <button
              type="button"
              onClick={() => onStepClick?.(i)}
              className="flex min-w-0 items-start gap-2.5 rounded-sm text-left hover:[&>span:first-child]:bg-accent-hover focus-visible:focus-ring"
            >
              {marker}
              {text}
            </button>
          ) : (
            <span className="flex min-w-0 items-start gap-2.5">
              {marker}
              {text}
            </span>
          );
          return (
            <li
              key={step.id}
              aria-current={state === "current" ? "step" : undefined}
              data-state={state}
              className={cn(vertical ? "relative pb-5 last:pb-0" : "flex min-w-0 flex-1 items-start gap-2")}
            >
              {vertical && i < steps.length - 1 && (
                <span aria-hidden className={cn("absolute left-[13px] top-8 bottom-1 w-0.5 rounded-full", i < current ? "bg-accent" : "bg-line")} />
              )}
              {body}
              {!vertical && i < steps.length - 1 && (
                <span aria-hidden className={cn("mt-3.5 h-0.5 min-w-4 flex-1 rounded-full", i < current ? "bg-accent" : "bg-line")} />
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
