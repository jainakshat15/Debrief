"use client";

import { useState, type ComponentProps } from "react";
import { Minus, Plus } from "lucide-react";
import { cn } from "./cn";
import { useFieldControlProps } from "./field";
import { controlVariants, type ControlSize } from "./input";

export interface NumberInputProps
  extends Omit<ComponentProps<"input">, "value" | "defaultValue" | "onChange" | "type" | "size" | "min" | "max" | "step"> {
  value?: number | null;
  defaultValue?: number | null;
  /** Called with the parsed number (null when empty). */
  onValueChange?: (value: number | null) => void;
  min?: number;
  max?: number;
  step?: number;
  /** Decimal places kept when clamping/stepping (default: from step). */
  precision?: number;
  size?: ControlSize;
  /** Hide the − / + buttons. */
  hideSteppers?: boolean;
  /** Unit shown after the number, e.g. "min", "marks". */
  unit?: string;
}

function decimals(n: number): number {
  const s = String(n);
  const i = s.indexOf(".");
  return i === -1 ? 0 : s.length - i - 1;
}

/** Number entry with − / + steppers. Clamps to min/max on blur; arrow keys step. */
export function NumberInput({
  value,
  defaultValue = null,
  onValueChange,
  min,
  max,
  step = 1,
  precision,
  size = "md",
  hideSteppers = false,
  unit,
  className,
  onBlur,
  onKeyDown,
  disabled,
  "aria-label": ariaLabel,
  ...props
}: NumberInputProps) {
  const wired = useFieldControlProps({ ...props, disabled });
  const places = precision ?? decimals(step);
  const isControlled = value !== undefined;
  const [inner, setInner] = useState<number | null>(defaultValue);
  const current = isControlled ? value : inner;
  const [draft, setDraft] = useState<string | null>(null);
  const text = draft ?? (current === null || current === undefined ? "" : String(current));

  const round = (n: number) => Number(n.toFixed(places));
  const clamp = (n: number) => Math.min(max ?? Infinity, Math.max(min ?? -Infinity, n));
  const commit = (next: number | null) => {
    if (!isControlled) setInner(next);
    onValueChange?.(next);
  };
  const stepBy = (dir: 1 | -1) => {
    const base = current ?? min ?? 0;
    commit(round(clamp(base + dir * step)));
    setDraft(null);
  };

  const stepperClass =
    "inline-grid h-full w-(--control-h) shrink-0 place-items-center text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink disabled:pointer-events-none disabled:opacity-40 focus-visible:focus-ring-inset";

  return (
    <div
      data-slot="number-input"
      className={cn(
        controlVariants({ size }),
        "flex items-stretch overflow-hidden p-0 focus-within:border-transparent focus-within:outline-2 focus-within:outline-offset-[-1px] focus-within:outline-focus",
        wired["aria-invalid"] && "border-danger",
        disabled && "bg-surface-2 opacity-60",
        className,
      )}
    >
      {!hideSteppers && (
        <button
          type="button"
          tabIndex={-1}
          aria-label="Decrease"
          disabled={disabled || (min !== undefined && current !== null && current !== undefined && current <= min)}
          onClick={() => stepBy(-1)}
          className={cn(stepperClass, "border-r border-line")}
        >
          <Minus aria-hidden className="size-4" />
        </button>
      )}
      <input
        {...props}
        {...wired}
        aria-label={ariaLabel}
        type="text"
        inputMode={places > 0 ? "decimal" : "numeric"}
        role="spinbutton"
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={current ?? undefined}
        autoComplete="off"
        value={text}
        onChange={(e) => {
          const raw = e.target.value;
          if (!/^-?\d*[.,]?\d*$/.test(raw)) return;
          setDraft(raw);
          const parsed = Number.parseFloat(raw.replace(",", "."));
          if (raw === "" || raw === "-") commit(null);
          else if (!Number.isNaN(parsed)) commit(parsed);
        }}
        onBlur={(e) => {
          if (current !== null && current !== undefined) {
            const fixed = round(clamp(current));
            if (fixed !== current) commit(fixed);
          }
          setDraft(null);
          onBlur?.(e);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowUp") {
            e.preventDefault();
            stepBy(1);
          } else if (e.key === "ArrowDown") {
            e.preventDefault();
            stepBy(-1);
          }
          onKeyDown?.(e);
        }}
        className="h-full w-full min-w-0 bg-transparent px-3 text-center text-ink tabular outline-none placeholder:text-ink-3"
      />
      {unit && <span className="flex items-center pr-3 text-small text-ink-3">{unit}</span>}
      {!hideSteppers && (
        <button
          type="button"
          tabIndex={-1}
          aria-label="Increase"
          disabled={disabled || (max !== undefined && current !== null && current !== undefined && current >= max)}
          onClick={() => stepBy(1)}
          className={cn(stepperClass, "border-l border-line")}
        >
          <Plus aria-hidden className="size-4" />
        </button>
      )}
    </div>
  );
}
