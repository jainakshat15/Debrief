"use client";

import { useEffect, useRef, useState, type ComponentProps } from "react";
import { Search, X } from "lucide-react";
import { Input } from "./input";
import type { ControlSize } from "./input";

export interface SearchInputProps extends Omit<ComponentProps<"input">, "value" | "defaultValue" | "onChange" | "size" | "type"> {
  value?: string;
  defaultValue?: string;
  /** Called with the new text (after `debounceMs`, immediately on clear). */
  onValueChange?: (value: string) => void;
  placeholder?: string;
  /** Accessible name (default "Search"). */
  label?: string;
  debounceMs?: number;
  size?: ControlSize;
  className?: string;
}

/** Search box with a clear button. Escape clears. */
export function SearchInput({
  value,
  defaultValue = "",
  onValueChange,
  placeholder = "Search",
  label = "Search",
  debounceMs = 0,
  size,
  className,
  onKeyDown,
  ...props
}: SearchInputProps) {
  const [text, setText] = useState(value ?? defaultValue);
  const [lastValue, setLastValue] = useState(value);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  // Follow the controlled value when it changes from outside.
  if (value !== lastValue) {
    setLastValue(value);
    if (value !== undefined) setText(value);
  }

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const emit = (next: string, immediate = false) => {
    if (timer.current) clearTimeout(timer.current);
    if (!onValueChange) return;
    if (immediate || debounceMs <= 0) onValueChange(next);
    else timer.current = setTimeout(() => onValueChange(next), debounceMs);
  };

  const clear = () => {
    setText("");
    emit("", true);
    inputRef.current?.focus();
  };

  return (
    <Input
      ref={inputRef}
      data-slot="search-input"
      type="search"
      role="searchbox"
      aria-label={label}
      autoComplete="off"
      enterKeyHint="search"
      placeholder={placeholder}
      size={size}
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        emit(e.target.value);
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape" && text) {
          e.preventDefault();
          e.stopPropagation();
          clear();
        }
        onKeyDown?.(e);
      }}
      leading={<Search aria-hidden />}
      trailing={
        text ? (
          <button
            type="button"
            aria-label="Clear search"
            onClick={clear}
            className="inline-grid size-7 place-items-center rounded-xs text-ink-3 hover:bg-surface-2 hover:text-ink focus-visible:focus-ring max-md:size-8"
          >
            <X aria-hidden className="size-4" />
          </button>
        ) : null
      }
      wrapperClassName={className}
      className="[&::-webkit-search-cancel-button]:appearance-none"
      {...props}
    />
  );
}
