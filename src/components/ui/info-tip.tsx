"use client";

import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Popover as PopoverPrimitive } from "radix-ui";
import { Info } from "lucide-react";
import { cn } from "./cn";

export interface InfoTipProps {
  /** One or two short sentences: what is counted and what to do. */
  children: ReactNode;
  /** Accessible name of the (i) button, e.g. "About Work to grade". Defaults to "More information". */
  label?: string;
  /** Optional "Learn more" link. */
  learnMoreHref?: string;
  learnMoreLabel?: string;
  side?: "top" | "right" | "bottom" | "left";
  className?: string;
}

type OpenReason = "hover" | "focus" | "click" | null;

const HOVER_OPEN_MS = 120;
const HOVER_CLOSE_MS = 150;

/**
 * The (i) icon. Opens on hover (mouse), keyboard focus and tap; Escape or tapping outside closes it.
 * Content can hold a "Learn more" link (reachable with Tab after opening with Enter/Space).
 */
export function InfoTip({
  children,
  label = "More information",
  learnMoreHref,
  learnMoreLabel = "Learn more",
  side = "top",
  className,
}: InfoTipProps) {
  const [open, setOpen] = useState(false);
  const reason = useRef<OpenReason>(null);
  const keyboardOpen = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const contentId = useId();

  const clear = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => clear, []);

  const show = useCallback((why: Exclude<OpenReason, null>) => {
    clear();
    reason.current = why;
    setOpen(true);
  }, []);
  const hide = useCallback(() => {
    clear();
    reason.current = null;
    setOpen(false);
  }, []);

  const scheduleHide = () => {
    if (reason.current !== "hover") return;
    clear();
    timer.current = setTimeout(hide, HOVER_CLOSE_MS);
  };

  return (
    <PopoverPrimitive.Root
      open={open}
      onOpenChange={(next) => (next ? show("click") : hide())}
    >
      <PopoverPrimitive.Trigger
        type="button"
        data-slot="info-tip"
        aria-label={label}
        aria-describedby={open ? contentId : undefined}
        className={cn(
          "relative inline-grid size-4 shrink-0 place-items-center rounded-full align-[-3px] text-ink-3 transition-colors",
          "hover:text-accent-ink aria-expanded:text-accent-ink focus-visible:outline-offset-1",
          // bigger tap target without changing layout
          "after:absolute after:-inset-2 after:content-['']",
          className,
        )}
        onPointerEnter={(e) => {
          if (e.pointerType !== "mouse" || (open && reason.current !== "hover")) return;
          clear();
          timer.current = setTimeout(() => show("hover"), HOVER_OPEN_MS);
        }}
        onPointerLeave={(e) => {
          if (e.pointerType !== "mouse") return;
          if (!open) clear();
          scheduleHide();
        }}
        onFocus={(e) => {
          if (!open && e.currentTarget.matches(":focus-visible")) show("focus");
        }}
        onBlur={(e) => {
          const next = e.relatedTarget;
          if (reason.current === "focus" && !(next instanceof Node && document.getElementById(contentId)?.contains(next))) hide();
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") keyboardOpen.current = true;
        }}
        onClick={(e) => {
          // Radix toggles on click; when hover or focus opened it, a click pins it open instead of closing.
          if (open && (reason.current === "hover" || reason.current === "focus")) {
            e.preventDefault();
            reason.current = "click";
            clear();
          }
        }}
      >
        <Info aria-hidden className="size-4" strokeWidth={1.75} />
      </PopoverPrimitive.Trigger>
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          id={contentId}
          data-slot="info-tip-content"
          side={side}
          sideOffset={8}
          collisionPadding={8}
          onOpenAutoFocus={(e) => {
            // Only move focus into the tip when it was opened from the keyboard and has a link.
            if (!(keyboardOpen.current && learnMoreHref)) e.preventDefault();
            keyboardOpen.current = false;
          }}
          onCloseAutoFocus={(e) => {
            if (reason.current !== "click") e.preventDefault();
          }}
          onPointerEnter={(e) => {
            if (e.pointerType === "mouse" && reason.current === "hover") clear();
          }}
          onPointerLeave={(e) => {
            if (e.pointerType === "mouse") scheduleHide();
          }}
          className={cn(
            "z-(--z-tooltip) max-w-[min(280px,calc(100vw-16px))] rounded-sm bg-ink px-3 py-2 text-small font-medium text-ink-inverse shadow-sm",
            "data-[state=open]:animate-fade-in data-[state=closed]:animate-fade-out",
          )}
        >
          <div className="text-pretty">{children}</div>
          {learnMoreHref && (
            <a
              href={learnMoreHref}
              className="mt-1.5 inline-block font-semibold text-ink-inverse underline underline-offset-2 focus-visible:outline-ink-inverse"
            >
              {learnMoreLabel}
            </a>
          )}
          <PopoverPrimitive.Arrow className="fill-ink" width={12} height={6} />
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}
