"use client";

import { useId, useRef, useState } from "react";
import { X } from "lucide-react";
import { cn } from "./cn";
import { useFieldControlProps } from "./field";

export interface TagInputProps {
  value?: string[];
  defaultValue?: string[];
  onValueChange?: (tags: string[]) => void;
  placeholder?: string;
  /** Stop accepting tags after this many. */
  maxTags?: number;
  /** Return an error message to reject a tag (e.g. invalid email). */
  validate?: (tag: string) => string | null | undefined;
  /** Case-insensitive duplicate check (default true). */
  caseInsensitive?: boolean;
  disabled?: boolean;
  id?: string;
  "aria-label"?: string;
  "aria-describedby"?: string;
  className?: string;
}

/** Type and press Enter or comma to add a tag (emails, keywords). Backspace removes the last one. */
export function TagInput({
  value,
  defaultValue = [],
  onValueChange,
  placeholder = "Type and press Enter",
  maxTags,
  validate,
  caseInsensitive = true,
  disabled,
  id,
  className,
  "aria-label": ariaLabel,
  "aria-describedby": describedBy,
}: TagInputProps) {
  const errorId = useId();
  const [inner, setInner] = useState<string[]>(defaultValue);
  const tags = value ?? inner;
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const wired = useFieldControlProps({
    id,
    "aria-describedby": [describedBy, error ? errorId : null].filter(Boolean).join(" ") || undefined,
    disabled,
  });
  const full = maxTags !== undefined && tags.length >= maxTags;

  const update = (next: string[]) => {
    if (value === undefined) setInner(next);
    onValueChange?.(next);
  };

  const add = (raw: string) => {
    const parts = raw.split(/[,\n]/).map((p) => p.trim()).filter(Boolean);
    if (parts.length === 0) return;
    const next = [...tags];
    for (const part of parts) {
      if (maxTags !== undefined && next.length >= maxTags) {
        setError(`You can add up to ${maxTags}.`);
        break;
      }
      const exists = next.some((t) => (caseInsensitive ? t.toLowerCase() === part.toLowerCase() : t === part));
      if (exists) {
        setError(`"${part}" is already added.`);
        continue;
      }
      const problem = validate?.(part);
      if (problem) {
        setError(problem);
        setDraft(part);
        update(next);
        return;
      }
      next.push(part);
      setError(null);
    }
    setDraft("");
    update(next);
  };

  const remove = (index: number) => {
    update(tags.filter((_, i) => i !== index));
    setError(null);
    inputRef.current?.focus();
  };

  return (
    <div className={cn("grid min-w-0 gap-1", className)}>
      <div
        data-slot="tag-input"
        onClick={() => inputRef.current?.focus()}
        className={cn(
          "flex min-h-(--control-h) w-full min-w-0 cursor-text flex-wrap items-center gap-1.5 rounded-sm border border-line-strong bg-surface px-1.5 py-1",
          "focus-within:border-transparent focus-within:outline-2 focus-within:outline-offset-[-1px] focus-within:outline-focus",
          (error || wired["aria-invalid"]) && "border-danger",
          disabled && "cursor-not-allowed bg-surface-2 opacity-60",
        )}
      >
        {tags.length > 0 && (
        <ul className="contents" aria-label="Added">
          {tags.map((tag, i) => (
            <li
              key={tag}
              className="inline-flex max-w-full items-center gap-1 rounded-full bg-surface-2 py-0.5 pl-2.5 pr-0.5 text-small font-semibold text-ink-2"
            >
              <span className="truncate">{tag}</span>
              <button
                type="button"
                disabled={disabled}
                aria-label={`Remove ${tag}`}
                onClick={(e) => {
                  e.stopPropagation();
                  remove(i);
                }}
                className="inline-grid size-6 place-items-center rounded-full hover:bg-line focus-visible:focus-ring max-md:size-7"
              >
                <X aria-hidden className="size-3.5" />
              </button>
            </li>
          ))}
        </ul>
        )}
        <input
          ref={inputRef}
          id={wired.id}
          aria-label={ariaLabel}
          aria-describedby={wired["aria-describedby"]}
          aria-invalid={error ? true : wired["aria-invalid"]}
          disabled={disabled || full}
          value={draft}
          placeholder={full ? `Limit of ${maxTags} reached` : tags.length === 0 ? placeholder : undefined}
          enterKeyHint="enter"
          onChange={(e) => {
            const v = e.target.value;
            if (v.includes(",")) add(v);
            else {
              setDraft(v);
              if (error) setError(null);
            }
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              if (draft.trim()) e.preventDefault();
              add(draft);
            } else if (e.key === "Backspace" && draft === "" && tags.length > 0) {
              e.preventDefault();
              remove(tags.length - 1);
            }
          }}
          onBlur={() => draft.trim() && add(draft)}
          onPaste={(e) => {
            const text = e.clipboardData.getData("text");
            if (/[,\n]/.test(text)) {
              e.preventDefault();
              add(draft + text);
            }
          }}
          className="h-[calc(var(--control-h)-10px)] min-w-24 flex-1 bg-transparent px-1.5 text-[0.9375rem] text-ink outline-none placeholder:text-ink-3"
        />
      </div>
      {error && (
        <p id={errorId} role="alert" className="text-caption font-medium text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
