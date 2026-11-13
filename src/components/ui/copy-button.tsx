"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Copy, TriangleAlert } from "lucide-react";
import { Button, type ButtonProps } from "./button";
import { IconButton } from "./icon-button";

export interface CopyButtonProps extends Omit<ButtonProps, "onClick" | "children" | "asChild"> {
  /** Text to copy. */
  value: string;
  /** Button text (default "Copy"). Ignored when `iconOnly`. */
  label?: string;
  copiedLabel?: string;
  /** Square icon button; `label` becomes its accessible name. */
  iconOnly?: boolean;
  onCopied?: () => void;
}

async function copyText(text: string): Promise<void> {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }
  // Fallback for non-secure contexts.
  const el = document.createElement("textarea");
  el.value = text;
  el.setAttribute("readonly", "");
  el.style.position = "fixed";
  el.style.opacity = "0";
  document.body.appendChild(el);
  el.select();
  const ok = document.execCommand("copy");
  el.remove();
  if (!ok) throw new Error("Copy failed");
}

/** Copies text (invite links, join codes) and confirms inline with "Copied". */
export function CopyButton({ value, label = "Copy", copiedLabel = "Copied", iconOnly = false, onCopied, variant, size, ...props }: CopyButtonProps) {
  const [state, setState] = useState<"idle" | "copied" | "error">("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const onClick = async () => {
    try {
      await copyText(value);
      setState("copied");
      onCopied?.();
    } catch {
      setState("error");
    }
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setState("idle"), 2000);
  };

  const icon = state === "copied" ? <Check aria-hidden /> : state === "error" ? <TriangleAlert aria-hidden /> : <Copy aria-hidden />;
  const text = state === "copied" ? copiedLabel : state === "error" ? "Couldn't copy" : label;
  const announce = (
    <span className="sr-only" aria-live="polite">
      {state === "copied" ? copiedLabel : state === "error" ? "Couldn't copy. Select the text and copy it manually." : ""}
    </span>
  );

  if (iconOnly) {
    return (
      <>
        <IconButton data-slot="copy-button" label={label} icon={icon} variant={variant === "primary" ? "primary" : "ghost"} size={size === "lg" ? "lg" : size === "sm" ? "sm" : "md"} onClick={onClick} disabled={props.disabled} />
        {announce}
      </>
    );
  }
  return (
    <>
      <Button data-slot="copy-button" variant={variant} size={size} iconLeft={icon} onClick={onClick} {...props}>
        {text}
      </Button>
      {announce}
    </>
  );
}
