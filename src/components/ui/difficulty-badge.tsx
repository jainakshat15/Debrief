"use client";

import { useId, useRef, type KeyboardEvent } from "react";
import { cn } from "./cn";

export const DIFFICULTY_LEVELS = ["easy", "medium", "hard"] as const;
export type DifficultyLevel = (typeof DIFFICULTY_LEVELS)[number];
export type DifficultyValue = DifficultyLevel | "mixed";

const LABEL: Record<DifficultyValue, string> = { easy: "Easy", medium: "Medium", hard: "Hard", mixed: "Mixed" };
const BARS: Record<DifficultyLevel, number> = { easy: 1, medium: 2, hard: 3 };
const TONE: Record<DifficultyValue, string> = {
  easy: "bg-accent-soft text-accent-ink",
  medium: "bg-warning-soft text-warning",
  hard: "bg-danger-soft text-danger",
  mixed: "bg-surface-2 text-ink",
};
const SEG: Record<DifficultyLevel, string> = { easy: "bg-accent", medium: "bg-warning", hard: "bg-danger" };

function SignalBars({ level }: { level: DifficultyLevel }) {
  const on = BARS[level];
  return (
    <span aria-hidden className="inline-flex h-2.5 shrink-0 items-end gap-[1.5px]">
      {[4, 7, 10].map((h, idx) => (
        <i key={h} className={cn("block w-[3px] rounded-[1px] bg-current", idx < on ? "opacity-100" : "opacity-25")} style={{ height: h }} />
      ))}
    </span>
  );
}

function MixDots() {
  return (
    <span aria-hidden className="inline-flex shrink-0 gap-0.5">
      <i className="size-[5px] rounded-full bg-accent" />
      <i className="size-[5px] rounded-full bg-warning" />
      <i className="size-[5px] rounded-full bg-danger" />
    </span>
  );
}

function Mark({ level }: { level: DifficultyValue }) {
  return level === "mixed" ? <MixDots /> : <SignalBars level={level} />;
}

export interface DifficultyBadgeProps {
  level: DifficultyValue;
  /** Bars only (the word is still read by screen readers). */
  compact?: boolean;
  className?: string;
}

/** Difficulty as a word plus 1–3 signal bars, so it reads without colour. */
export function DifficultyBadge({ level, compact = false, className }: DifficultyBadgeProps) {
  return (
    <span
      data-slot="difficulty-badge"
      data-level={level}
      title={compact ? `Difficulty: ${LABEL[level]}` : undefined}
      className={cn(
        "inline-flex items-center gap-[5px] whitespace-nowrap rounded-full align-middle text-caption leading-[1.35] font-strong",
        compact ? "px-1.5 py-[3px]" : "py-0.5 pr-2 pl-[7px]",
        TONE[level],
        className,
      )}
    >
      <Mark level={level} />
      <span className={compact ? "sr-only" : undefined}>
        <span className="sr-only">Difficulty: </span>
        {LABEL[level]}
      </span>
    </span>
  );
}

export interface DifficultyPickerProps {
  value: DifficultyValue | null;
  onValueChange: (value: DifficultyValue) => void;
  /** Include "Mixed" (for quizzes/sets). */
  allowMixed?: boolean;
  size?: "sm" | "md";
  label?: string;
  disabled?: boolean;
  className?: string;
}

/** Radio group to pick a difficulty level (arrow keys move and select). */
export function DifficultyPicker({
  value,
  onValueChange,
  allowMixed = false,
  size = "md",
  label = "Difficulty",
  disabled,
  className,
}: DifficultyPickerProps) {
  const options: DifficultyValue[] = allowMixed ? [...DIFFICULTY_LEVELS, "mixed"] : [...DIFFICULTY_LEVELS];
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const focusIndex = value ? options.indexOf(value) : 0;

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>, idx: number) => {
    const delta = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!delta) return;
    e.preventDefault();
    const next = (idx + delta + options.length) % options.length;
    const opt = options[next];
    if (opt) {
      onValueChange(opt);
      refs.current[next]?.focus();
    }
  };

  return (
    <div
      role="radiogroup"
      aria-label={label}
      aria-disabled={disabled || undefined}
      data-slot="difficulty-picker"
      className={cn("inline-flex max-w-full flex-wrap overflow-hidden rounded-sm border border-line-strong bg-surface", className)}
    >
      {options.map((opt, idx) => {
        const on = value === opt;
        return (
          <button
            key={opt}
            ref={(el) => {
              refs.current[idx] = el;
            }}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={idx === (focusIndex < 0 ? 0 : focusIndex) ? 0 : -1}
            disabled={disabled}
            onClick={() => onValueChange(opt)}
            onKeyDown={(e) => onKeyDown(e, idx)}
            className={cn(
              "inline-flex items-center gap-1.5 border-r border-line font-semibold text-ink-2 last:border-r-0 hover:bg-surface-2 focus-visible:focus-ring-inset disabled:opacity-50",
              size === "sm" ? "min-h-8 px-2.5 text-[0.78rem]" : "min-h-9 px-3 text-[0.84rem] max-md:min-h-10",
              on && cn("font-bold shadow-[inset_0_-2px_0_currentColor]", TONE[opt]),
              "max-sm:flex-1 max-sm:justify-center",
            )}
          >
            <Mark level={opt} />
            {LABEL[opt]}
          </button>
        );
      })}
    </div>
  );
}

export interface DifficultyMixProps {
  easy: number;
  medium: number;
  hard: number;
  /** Hide the "3 easy · 2 medium · 1 hard" text. */
  hideText?: boolean;
  className?: string;
}

/** A bar of easy/medium/hard counts with a text summary. Hard is hatched so it reads without colour. */
export function DifficultyMix({ easy, medium, hard, hideText = false, className }: DifficultyMixProps) {
  const id = useId();
  const total = easy + medium + hard;
  const counts: Record<DifficultyLevel, number> = { easy, medium, hard };
  const text = DIFFICULTY_LEVELS.filter((l) => counts[l] > 0)
    .map((l) => `${counts[l]} ${l}`)
    .join(" · ");
  return (
    <div data-slot="difficulty-mix" className={cn("flex flex-wrap items-center gap-2", className)}>
      <div
        role="img"
        aria-labelledby={hideText ? undefined : id}
        aria-label={hideText ? `Difficulty mix: ${text || "no questions"}` : undefined}
        className="flex h-1.5 max-w-40 min-w-15 flex-[1_1_80px] gap-0.5 overflow-hidden rounded-full bg-surface-2"
      >
        {total > 0 &&
          DIFFICULTY_LEVELS.map((l) =>
            counts[l] > 0 ? (
              <i
                key={l}
                className={cn("block min-w-1", SEG[l])}
                style={{
                  flexGrow: counts[l],
                  backgroundImage:
                    l === "hard" ? "repeating-linear-gradient(135deg, transparent 0 3px, rgb(255 255 255 / 0.35) 3px 5px)" : undefined,
                }}
              />
            ) : null,
          )}
      </div>
      {!hideText && (
        <span id={id} className="text-caption text-ink-2">
          {text || "No questions yet"}
        </span>
      )}
    </div>
  );
}
