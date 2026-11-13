"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ComponentProps } from "react";
import { cn } from "./cn";
import { useFieldControlProps } from "./field";

const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

export interface TextareaProps extends ComponentProps<"textarea"> {
  /** Grow with content (default true). */
  autoGrow?: boolean;
  minRows?: number;
  /** Stop growing after this many rows, then scroll. */
  maxRows?: number;
  /** Show "12 / 500" under the box (needs maxLength for the limit). */
  showCount?: boolean;
}

/** Multi-line text that grows with its content. */
export function Textarea({
  className,
  autoGrow = true,
  minRows = 3,
  maxRows = 12,
  showCount = false,
  maxLength,
  onChange,
  value,
  defaultValue,
  ref,
  style,
  ...props
}: TextareaProps) {
  const wired = useFieldControlProps(props);
  const inner = useRef<HTMLTextAreaElement | null>(null);
  const [count, setCount] = useState(() => String(value ?? defaultValue ?? "").length);

  const setRefs = useCallback(
    (node: HTMLTextAreaElement | null) => {
      inner.current = node;
      if (typeof ref === "function") ref(node);
      else if (ref) ref.current = node;
    },
    [ref],
  );

  const resize = useCallback(() => {
    const el = inner.current;
    if (!el || !autoGrow) return;
    // Browsers with `field-sizing: content` size natively; this fallback handles the rest.
    if (typeof CSS !== "undefined" && CSS.supports?.("field-sizing", "content")) return;
    const cs = window.getComputedStyle(el);
    const line = Number.parseFloat(cs.lineHeight) || 22;
    const pad = Number.parseFloat(cs.paddingTop) + Number.parseFloat(cs.paddingBottom) + Number.parseFloat(cs.borderTopWidth) + Number.parseFloat(cs.borderBottomWidth);
    el.style.height = "auto";
    const max = line * maxRows + pad;
    el.style.height = `${Math.min(el.scrollHeight + Number.parseFloat(cs.borderTopWidth) + Number.parseFloat(cs.borderBottomWidth), max)}px`;
    el.style.overflowY = el.scrollHeight > max ? "auto" : "hidden";
  }, [autoGrow, maxRows]);

  useIsoLayoutEffect(() => {
    resize();
    if (value !== undefined) setCount(String(value).length);
  }, [value, resize]);

  return (
    <div data-slot="textarea" className="grid min-w-0 gap-1">
      <textarea
        ref={setRefs}
        value={value}
        defaultValue={defaultValue}
        maxLength={maxLength}
        rows={minRows}
        onChange={(e) => {
          setCount(e.target.value.length);
          resize();
          onChange?.(e);
        }}
        {...props}
        {...wired}
        style={{
          ...(autoGrow ? { fieldSizing: "content", minHeight: `calc(${minRows} * 1.5em + 18px)`, maxHeight: `calc(${maxRows} * 1.5em + 18px)` } : null),
          ...style,
        }}
        className={cn(
          "w-full min-w-0 rounded-sm border border-line-strong bg-surface px-3 py-2 text-[0.9375rem] leading-normal text-ink placeholder:text-ink-3",
          "focus-visible:border-transparent focus-visible:outline-2 focus-visible:outline-offset-[-1px] focus-visible:outline-focus",
          "disabled:cursor-not-allowed disabled:bg-surface-2 disabled:opacity-60 aria-invalid:border-danger aria-invalid:focus-visible:outline-danger",
          autoGrow ? "resize-none" : "resize-y",
          className,
        )}
      />
      {showCount && (
        <p className="justify-self-end text-caption text-ink-3 tabular" aria-live="polite">
          {maxLength ? `${count} / ${maxLength}` : count}
          <span className="sr-only"> characters</span>
        </p>
      )}
    </div>
  );
}
