"use client";

import type { ReactNode } from "react";
import { ArrowUpDown, ChevronDown } from "lucide-react";
import { cn } from "./cn";
import { Button } from "./button";
import { Chip } from "./chip";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./dropdown-menu";
import { SearchInput } from "./search-input";

export interface FilterOption {
  value: string;
  label: string;
  /** Number of matching items, shown next to the option. */
  count?: number;
}

export interface FilterDef {
  id: string;
  /** Shown on the chip, e.g. "Batch". */
  label: string;
  options: FilterOption[];
  value: string[];
  onChange: (value: string[]) => void;
  /** Allow several values (checkboxes). Defaults to true; false = pick one (radio). */
  multiple?: boolean;
}

export interface SortDef {
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
  /** Prefix on the button, default "Sort". */
  label?: string;
}

export interface FilterBarProps {
  search?: {
    value: string;
    onValueChange: (value: string) => void;
    placeholder?: string;
    /** Accessible name, default "Search". */
    label?: string;
    debounceMs?: number;
  };
  filters?: FilterDef[];
  sort?: SortDef;
  /** Show removable chips for the active filter values and a "Clear filters" button (default true). */
  showActive?: boolean;
  /** Called by "Clear filters" in addition to clearing every filter (e.g. to reset search). */
  onClearAll?: () => void;
  /** Buttons at the end (e.g. "Add student"). */
  actions?: ReactNode;
  /** Text describing the result, e.g. "12 students". Announced politely. */
  resultLabel?: ReactNode;
  className?: string;
}

const triggerClass = cn(
  "inline-flex min-h-8 max-w-full items-center gap-1.5 rounded-full border px-3 text-[0.8125rem] font-semibold whitespace-nowrap",
  "transition-colors duration-(--motion-fast) focus-visible:focus-ring max-md:min-h-10 max-sm:w-full max-sm:justify-between",
  "[&_svg]:size-3.5 [&_svg]:shrink-0",
);

/** Search + filter chips + sort for lists and tables. Wraps two-up on phones. */
export function FilterBar({ search, filters = [], sort, showActive = true, onClearAll, actions, resultLabel, className }: FilterBarProps) {
  const active = filters.flatMap((f) =>
    f.value.map((v) => ({ filter: f, value: v, label: f.options.find((o) => o.value === v)?.label ?? v })),
  );
  const sortLabel = sort?.options.find((o) => o.value === sort.value)?.label;

  const clearAll = () => {
    for (const f of filters) if (f.value.length) f.onChange([]);
    onClearAll?.();
  };

  return (
    <div data-slot="filter-bar" role="search" className={cn("grid min-w-0 gap-2.5", className)}>
      <div className="flex min-w-0 flex-wrap items-center gap-2 max-sm:grid max-sm:grid-cols-2">
        {search && (
          <SearchInput
            value={search.value}
            onValueChange={search.onValueChange}
            placeholder={search.placeholder ?? "Search"}
            label={search.label ?? "Search"}
            debounceMs={search.debounceMs}
            className="min-w-[200px] flex-[1_1_240px] max-sm:col-span-2 max-sm:min-w-0"
          />
        )}
        {filters.map((f) => {
          const count = f.value.length;
          const multiple = f.multiple ?? true;
          const single = !multiple && count === 1 ? f.options.find((o) => o.value === f.value[0])?.label : undefined;
          return (
            <DropdownMenu key={f.id}>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  aria-label={`${f.label}${count ? `, ${count} selected` : ""}`}
                  className={cn(
                    triggerClass,
                    count
                      ? "border-accent bg-accent-soft text-accent-ink"
                      : "border-line bg-surface text-ink-2 hover:border-accent hover:text-accent-ink",
                  )}
                >
                  <span className="min-w-0 truncate">
                    {f.label}
                    {single ? `: ${single}` : ""}
                  </span>
                  {multiple && count > 0 && (
                    <span aria-hidden className="grid h-4.5 min-w-4.5 place-items-center rounded-full bg-accent px-1 text-[0.6875rem] text-accent-contrast tabular">
                      {count}
                    </span>
                  )}
                  <ChevronDown aria-hidden />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="max-h-80 min-w-52 overflow-y-auto">
                <DropdownMenuLabel>{f.label}</DropdownMenuLabel>
                {multiple ? (
                  f.options.map((o) => (
                    <DropdownMenuCheckboxItem
                      key={o.value}
                      checked={f.value.includes(o.value)}
                      onSelect={(e) => e.preventDefault()}
                      onCheckedChange={(on) =>
                        f.onChange(on === true ? [...f.value, o.value] : f.value.filter((v) => v !== o.value))
                      }
                    >
                      <span className="flex-1">{o.label}</span>
                      {o.count !== undefined && <span className="ms-3 text-caption text-ink-3 tabular">{o.count}</span>}
                    </DropdownMenuCheckboxItem>
                  ))
                ) : (
                  <DropdownMenuRadioGroup value={f.value[0] ?? ""} onValueChange={(v) => f.onChange(v ? [v] : [])}>
                    {f.options.map((o) => (
                      <DropdownMenuRadioItem key={o.value} value={o.value}>
                        <span className="flex-1">{o.label}</span>
                        {o.count !== undefined && <span className="ms-3 text-caption text-ink-3 tabular">{o.count}</span>}
                      </DropdownMenuRadioItem>
                    ))}
                  </DropdownMenuRadioGroup>
                )}
                {count > 0 && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onSelect={() => f.onChange([])}>Clear {f.label.toLowerCase()}</DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          );
        })}
        {sort && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" className={cn(triggerClass, "border-line bg-surface text-ink-2 hover:text-ink")}>
                <ArrowUpDown aria-hidden />
                <span className="min-w-0 truncate">
                  {sort.label ?? "Sort"}
                  {sortLabel ? `: ${sortLabel}` : ""}
                </span>
                <ChevronDown aria-hidden />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-48">
              <DropdownMenuLabel>{sort.label ?? "Sort"}</DropdownMenuLabel>
              <DropdownMenuRadioGroup value={sort.value} onValueChange={sort.onChange}>
                {sort.options.map((o) => (
                  <DropdownMenuRadioItem key={o.value} value={o.value}>
                    {o.label}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        {actions && <div className="ms-auto flex flex-wrap items-center gap-2 max-sm:col-span-2 max-sm:ms-0 max-sm:[&>*]:flex-1">{actions}</div>}
      </div>
      {(resultLabel || (showActive && active.length > 0)) && (
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          {resultLabel && (
            <span className="text-small text-ink-3" aria-live="polite">
              {resultLabel}
            </span>
          )}
          {showActive &&
            active.map((a) => (
              <Chip
                key={`${a.filter.id}:${a.value}`}
                tone="accent"
                removeLabel={`${a.filter.label}: ${a.label}`}
                onRemove={() => a.filter.onChange(a.filter.value.filter((v) => v !== a.value))}
              >
                <span className="font-medium text-ink-2">{a.filter.label}:</span> {a.label}
              </Chip>
            ))}
          {showActive && active.length > 0 && (
            <Button variant="link" size="sm" onClick={clearAll}>
              Clear filters
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
