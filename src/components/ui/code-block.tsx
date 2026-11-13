"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Copy, WrapText } from "lucide-react";
import { cn } from "./cn";

export interface CodeBlockProps {
  code: string;
  /** Shown as a label in the header (e.g. "python"). */
  language?: string;
  /** Show the copy button (default true). */
  copyable?: boolean;
  /** Start with long lines wrapped. A toggle is shown either way. */
  wrap?: boolean;
  className?: string;
}

/** Preformatted code with a language label, copy button and wrap toggle. Scrolls sideways by default. */
export function CodeBlock({ code, language, copyable = true, wrap: initialWrap = false, className }: CodeBlockProps) {
  const [copied, setCopied] = useState(false);
  const [wrap, setWrap] = useState(initialWrap);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  };

  const btn =
    "relative inline-flex h-7 items-center gap-1 rounded-xs px-1.5 text-caption font-semibold text-ink-3 hover:bg-surface hover:text-ink focus-visible:focus-ring max-md:h-9 [&_svg]:size-3.5";

  return (
    <div data-slot="code-block" className={cn("min-w-0 overflow-hidden rounded-sm border border-line bg-surface-2", className)}>
      <div className="flex items-center justify-between gap-2 border-b border-line py-1 pr-1 pl-3">
        <span className="font-mono text-caption text-ink-3">{language ?? "code"}</span>
        <div className="flex items-center gap-0.5">
          <button type="button" className={btn} aria-pressed={wrap} onClick={() => setWrap((w) => !w)}>
            <WrapText aria-hidden />
            <span className="max-sm:sr-only">Wrap</span>
          </button>
          {copyable && (
            <button type="button" className={btn} onClick={copy}>
              {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
              <span>{copied ? "Copied" : "Copy"}</span>
              <span aria-live="polite" className="sr-only">
                {copied ? "Code copied" : ""}
              </span>
            </button>
          )}
        </div>
      </div>
      <pre
        tabIndex={0}
        aria-label={language ? `${language} code` : "Code"}
        className={cn(
          "overflow-x-auto p-3 font-mono text-[0.8125rem] leading-relaxed text-ink focus-visible:focus-ring-inset",
          wrap ? "break-words whitespace-pre-wrap" : "whitespace-pre",
        )}
      >
        <code>{code}</code>
      </pre>
    </div>
  );
}
