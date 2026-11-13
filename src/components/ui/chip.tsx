"use client";

import type { ComponentProps, MouseEventHandler, ReactNode } from "react";
import { X } from "lucide-react";
import { cn } from "./cn";
import type { Tone } from "./badge";

const toneClasses: Record<Tone, string> = {
  neutral: "bg-surface-2 text-ink-2",
  accent: "bg-accent-soft text-accent-ink",
  success: "bg-success-soft text-success",
  warning: "bg-warning-soft text-warning",
  danger: "bg-danger-soft text-danger",
  info: "bg-info-soft text-info",
};

export interface ChipProps extends Omit<ComponentProps<"span">, "onClick"> {
  children: ReactNode;
  tone?: Tone;
  /** Toggle chips (filters): renders a button with aria-pressed. */
  selected?: boolean;
  onClick?: MouseEventHandler<HTMLButtonElement>;
  /** Adds a remove (x) button. */
  onRemove?: () => void;
  /** Accessible text for the remove button's label when children isn't plain text. */
  removeLabel?: string;
  icon?: ReactNode;
  disabled?: boolean;
}

function textOf(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  return "";
}

/** A compact token: a filter (clickable, toggles), a selected value (removable) or a tag. */
export function Chip({
  children,
  tone = "neutral",
  selected,
  onClick,
  onRemove,
  removeLabel,
  icon,
  disabled,
  className,
  ...props
}: ChipProps) {
  const interactive = Boolean(onClick);
  const base =
    "inline-flex min-h-7 max-w-full items-center gap-1.5 rounded-full text-[0.78rem] font-semibold whitespace-nowrap [&_svg]:size-3.5 [&_svg]:shrink-0";
  const label = <span className="min-w-0 truncate">{children}</span>;

  if (interactive) {
    return (
      <span data-slot="chip" className={cn("inline-flex max-w-full items-center", className)} {...props}>
        <button
          type="button"
          aria-pressed={selected ?? undefined}
          disabled={disabled}
          onClick={onClick}
          className={cn(
            base,
            "border px-3 transition-colors duration-(--motion-fast) focus-visible:focus-ring max-md:min-h-8 disabled:opacity-50",
            selected
              ? "border-accent bg-accent-soft text-accent-ink"
              : "border-line bg-surface text-ink-2 hover:border-accent hover:text-accent-ink",
            onRemove && "rounded-r-none border-r-0 pr-1.5",
          )}
        >
          {icon}
          {label}
        </button>
        {onRemove && (
          <RemoveButton
            label={`Remove ${removeLabel ?? textOf(children)}`.trim()}
            onRemove={onRemove}
            disabled={disabled}
            className={cn(
              "h-full min-h-7 rounded-r-full border border-l-0 pr-2 pl-1 max-md:min-h-8",
              selected ? "border-accent bg-accent-soft text-accent-ink" : "border-line bg-surface text-ink-3",
            )}
          />
        )}
      </span>
    );
  }

  return (
    <span
      data-slot="chip"
      aria-disabled={disabled || undefined}
      className={cn(base, "px-2.5", toneClasses[tone], onRemove && "pr-1", disabled && "opacity-50", className)}
      {...props}
    >
      {icon}
      {label}
      {onRemove && (
        <RemoveButton
          label={`Remove ${removeLabel ?? textOf(children)}`.trim()}
          onRemove={onRemove}
          disabled={disabled}
          className="rounded-full"
        />
      )}
    </span>
  );
}

function RemoveButton({ label, onRemove, disabled, className }: { label: string; onRemove: () => void; disabled?: boolean; className?: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onRemove}
      className={cn(
        "relative inline-grid shrink-0 place-items-center p-0.5 opacity-70 transition-opacity hover:opacity-100 focus-visible:focus-ring",
        "after:absolute after:-inset-1.5 after:content-['']",
        className,
      )}
    >
      <X aria-hidden className="size-3.5" />
    </button>
  );
}
