"use client";

import { useId, useMemo, useState, type ReactNode } from "react";
import { Popover as PopoverPrimitive } from "radix-ui";
import { Command } from "cmdk";
import { Check, ChevronsUpDown, Search, X } from "lucide-react";
import { cn } from "./cn";
import { useField, useFieldControlProps } from "./field";
import { controlVariants, type ControlSize } from "./input";
import { popoverSurface } from "./popover";

export interface ComboboxOption {
  value: string;
  label: string;
  description?: string;
  disabled?: boolean;
  group?: string;
}

interface ComboboxBaseProps {
  options: ComboboxOption[];
  placeholder?: string;
  searchPlaceholder?: string;
  /** Shown when nothing matches the search. */
  emptyMessage?: ReactNode;
  disabled?: boolean;
  size?: ControlSize;
  className?: string;
  id?: string;
  "aria-label"?: string;
  "aria-describedby"?: string;
  "aria-invalid"?: boolean;
  /** Multi only: max chips shown in the control before "+N". */
  maxVisibleChips?: number;
}

export interface ComboboxSingleProps extends ComboboxBaseProps {
  multiple?: false;
  value?: string | null;
  defaultValue?: string | null;
  onValueChange?: (value: string | null) => void;
  /** Allow clearing the selection (default true). */
  clearable?: boolean;
}

export interface ComboboxMultiProps extends ComboboxBaseProps {
  multiple: true;
  value?: string[];
  defaultValue?: string[];
  onValueChange?: (value: string[]) => void;
}

export type ComboboxProps = ComboboxSingleProps | ComboboxMultiProps;

function useControlled<T>(value: T | undefined, defaultValue: T): [T, (next: T) => void] {
  const [inner, setInner] = useState<T>(defaultValue);
  const isControlled = value !== undefined;
  return [isControlled ? value : inner, (next: T) => (isControlled ? undefined : setInner(next))];
}

/** Searchable select for long lists (students, batches, topics). Single or multiple values. */
export function Combobox(props: ComboboxProps) {
  const {
    options,
    placeholder = props.multiple ? "Choose one or more…" : "Choose…",
    searchPlaceholder = "Search…",
    emptyMessage = "No matches",
    disabled,
    size = "md",
    className,
    maxVisibleChips = 3,
  } = props;
  const wired = useFieldControlProps({
    id: props.id,
    "aria-describedby": props["aria-describedby"],
    "aria-invalid": props["aria-invalid"],
    disabled,
  });
  const field = useField();
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");

  const [single, setSingle] = useControlled<string | null>(
    props.multiple ? undefined : props.value,
    props.multiple ? null : (props.defaultValue ?? null),
  );
  const [multi, setMulti] = useControlled<string[]>(props.multiple ? props.value : undefined, props.multiple ? (props.defaultValue ?? []) : []);
  const selected = useMemo(() => (props.multiple ? multi : single ? [single] : []), [props.multiple, multi, single]);
  const byValue = useMemo(() => new Map(options.map((o) => [o.value, o])), [options]);

  const groups = useMemo(() => {
    const map = new Map<string, ComboboxOption[]>();
    for (const o of options) map.set(o.group ?? "", [...(map.get(o.group ?? "") ?? []), o]);
    return [...map.entries()];
  }, [options]);

  const choose = (value: string) => {
    if (props.multiple) {
      const next = multi.includes(value) ? multi.filter((v) => v !== value) : [...multi, value];
      setMulti(next);
      props.onValueChange?.(next);
    } else {
      const next = single === value && props.clearable !== false ? null : value;
      setSingle(next);
      props.onValueChange?.(next);
      setOpen(false);
      setSearch("");
    }
  };

  const remove = (value: string) => {
    if (!props.multiple) return;
    const next = multi.filter((v) => v !== value);
    setMulti(next);
    props.onValueChange?.(next);
  };

  const label = props.multiple
    ? selected.length === 0
      ? placeholder
      : `${selected.length} selected`
    : single
      ? (byValue.get(single)?.label ?? single)
      : placeholder;

  const visibleChips = selected.slice(0, maxVisibleChips);
  const hiddenCount = selected.length - visibleChips.length;

  return (
    <PopoverPrimitive.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setSearch("");
      }}
    >
      <PopoverPrimitive.Anchor asChild>
        <div
          data-slot="combobox"
          data-invalid={wired["aria-invalid"] ? true : undefined}
          className={cn(
            controlVariants({ size }),
            "flex h-auto items-center gap-1.5 py-1 pr-1 focus-within:border-transparent focus-within:outline-2 focus-within:outline-offset-[-1px] focus-within:outline-focus",
            props.multiple && selected.length > 0 ? "min-h-(--control-h) flex-wrap pl-1.5" : "min-h-(--control-h)",
            wired["aria-invalid"] && "border-danger",
            disabled && "cursor-not-allowed bg-surface-2 opacity-60",
            className,
          )}
        >
          {props.multiple &&
            visibleChips.map((value) => {
              const option = byValue.get(value);
              return (
                <span
                  key={value}
                  className="inline-flex max-w-full items-center gap-1 rounded-full bg-accent-soft py-0.5 pl-2.5 pr-0.5 text-small font-semibold text-accent-ink"
                >
                  <span className="truncate">{option?.label ?? value}</span>
                  <button
                    type="button"
                    disabled={disabled}
                    aria-label={`Remove ${option?.label ?? value}`}
                    onClick={() => remove(value)}
                    className="inline-grid size-6 place-items-center rounded-full hover:bg-accent/15 focus-visible:focus-ring max-md:size-7"
                  >
                    <X aria-hidden className="size-3.5" />
                  </button>
                </span>
              );
            })}
          {props.multiple && hiddenCount > 0 && <span className="px-1 text-small font-semibold text-ink-2">+{hiddenCount}</span>}
          <PopoverPrimitive.Trigger
            type="button"
            role="combobox"
            id={wired.id}
            disabled={disabled}
            aria-label={props["aria-label"]}
            aria-labelledby={!props["aria-label"] && field && wired.id ? `${field.labelId} ${wired.id}` : undefined}
            aria-describedby={wired["aria-describedby"]}
            aria-invalid={wired["aria-invalid"]}
            aria-expanded={open}
            aria-controls={open ? listId : undefined}
            aria-haspopup="listbox"
            className={cn(
              "flex min-h-[calc(var(--control-h)-10px)] min-w-16 flex-1 items-center justify-between gap-2 rounded-xs bg-transparent pl-1.5 text-left outline-none",
              selected.length === 0 || props.multiple ? "text-ink-3" : "text-ink",
            )}
          >
            <span className="truncate">
              {props.multiple && selected.length > 0 ? (
                <>
                  <span aria-hidden>Add…</span>
                  <span className="sr-only">{label}</span>
                </>
              ) : (
                label
              )}
            </span>
            <ChevronsUpDown aria-hidden className="mr-1 size-4 shrink-0 text-ink-3" />
          </PopoverPrimitive.Trigger>
        </div>
      </PopoverPrimitive.Anchor>
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          data-slot="combobox-content"
          align="start"
          sideOffset={4}
          collisionPadding={8}
          className={cn(popoverSurface, "z-(--z-popover) w-(--radix-popover-trigger-width) min-w-[min(280px,calc(100vw-16px))] max-w-[calc(100vw-16px)] p-0")}
        >
          <Command loop shouldFilter className="flex max-h-[min(340px,var(--radix-popover-content-available-height))] flex-col">
            <div className="flex items-center gap-2 border-b border-line px-3">
              <Search aria-hidden className="size-4 shrink-0 text-ink-3" />
              <Command.Input
                value={search}
                onValueChange={setSearch}
                placeholder={searchPlaceholder}
                aria-label={searchPlaceholder}
                className="h-10 w-full min-w-0 bg-transparent text-[0.9375rem] text-ink outline-none placeholder:text-ink-3"
              />
            </div>
            <Command.List id={listId} aria-multiselectable={props.multiple || undefined} className="overflow-y-auto overscroll-contain p-1">
              <Command.Empty className="px-3 py-6 text-center text-small text-ink-3">{emptyMessage}</Command.Empty>
              {groups.map(([group, items]) => (
                <Command.Group
                  key={group || "_"}
                  heading={group || undefined}
                  className="[&_[cmdk-group-heading]]:eyebrow [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:pt-2"
                >
                  {items.map((option) => {
                    const isSelected = selected.includes(option.value);
                    return (
                      <Command.Item
                        key={option.value}
                        value={option.value}
                        keywords={[option.label, option.description ?? ""]}
                        disabled={option.disabled}
                        data-checked={isSelected || undefined}
                        onSelect={() => choose(option.value)}
                        className={cn(
                          "relative flex min-h-9 cursor-pointer select-none items-center gap-2 rounded-sm py-1.5 pl-8 pr-2 text-[0.9375rem] outline-none max-md:min-h-11",
                          "data-[selected=true]:bg-surface-2 data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-50",
                          isSelected && "font-semibold",
                        )}
                      >
                        <span className="absolute left-2 inline-flex size-4 items-center justify-center text-accent-ink">
                          {isSelected && <Check aria-hidden className="size-4" />}
                        </span>
                        <span className="grid min-w-0">
                          <span className="truncate">{option.label}</span>
                          {option.description && <span className="truncate text-caption font-normal text-ink-3">{option.description}</span>}
                        </span>
                        {isSelected && <span className="sr-only">(selected)</span>}
                      </Command.Item>
                    );
                  })}
                </Command.Group>
              ))}
            </Command.List>
          </Command>
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}
