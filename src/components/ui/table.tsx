import type { ComponentProps } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import { cn } from "./cn";

export interface TableContainerProps extends ComponentProps<"div"> {
  /**
   * Keep the first column in place while the table scrolls sideways on tablets and phones.
   * Use for comparison grids (marks, attendance); row lists should use DataTable's phone cards instead.
   */
  stickyFirstColumn?: boolean;
  /** Draw the outer border and rounded corners (default true). */
  bordered?: boolean;
}

/** Horizontal scroll wrapper with the table's card surface. */
export function TableContainer({ className, stickyFirstColumn = false, bordered = true, ...props }: TableContainerProps) {
  return (
    <div
      data-slot="table-container"
      className={cn(
        "relative w-full min-w-0 overflow-x-auto overscroll-x-contain bg-surface",
        bordered && "rounded-md border border-line",
        stickyFirstColumn && [
          "max-md:[&_tr>:first-child]:sticky max-md:[&_tr>:first-child]:left-0 max-md:[&_tr>:first-child]:z-(--z-raised)",
          "max-md:[&_tr>:first-child]:bg-surface max-md:[&_tr>:first-child]:shadow-[1px_0_0_var(--line)]",
          "max-md:[&_thead_tr>:first-child]:bg-surface-2",
        ],
        className,
      )}
      {...props}
    />
  );
}

export function Table({ className, ...props }: ComponentProps<"table">) {
  return <table data-slot="table" className={cn("w-full caption-bottom border-collapse text-[0.875rem]", className)} {...props} />;
}

export function TableHeader({ className, ...props }: ComponentProps<"thead">) {
  return <thead data-slot="table-header" className={cn("bg-surface-2", className)} {...props} />;
}

export function TableBody({ className, ...props }: ComponentProps<"tbody">) {
  return <tbody data-slot="table-body" className={cn("[&>tr:last-child>*]:border-b-0", className)} {...props} />;
}

export function TableFooter({ className, ...props }: ComponentProps<"tfoot">) {
  return <tfoot data-slot="table-footer" className={cn("border-t border-line bg-surface-2 font-semibold", className)} {...props} />;
}

export interface TableRowProps extends ComponentProps<"tr"> {
  /** Highlight as selected. */
  selected?: boolean;
  /** Show a hover state and pointer (the row has an onClick). */
  interactive?: boolean;
}

export function TableRow({ className, selected, interactive, ...props }: TableRowProps) {
  return (
    <tr
      data-slot="table-row"
      data-state={selected ? "selected" : undefined}
      className={cn(
        "transition-colors duration-(--motion-fast)",
        interactive && "cursor-pointer hover:[&>td]:bg-surface-2",
        selected && "[&>td]:bg-accent-soft hover:[&>td]:bg-accent-soft",
        className,
      )}
      {...props}
    />
  );
}

export type SortDirection = "asc" | "desc";

export interface TableHeadProps extends ComponentProps<"th"> {
  align?: "left" | "center" | "right";
  /** Current sort of this column (false = sortable but not sorted). Leave undefined for non-sortable columns. */
  sortDirection?: SortDirection | false;
  /** Makes the header a sort button. */
  onSort?: () => void;
}

const alignClass = { left: "text-left", center: "text-center", right: "text-right" } as const;

export function TableHead({ className, align = "left", sortDirection, onSort, children, scope = "col", ...props }: TableHeadProps) {
  const sortable = typeof onSort === "function";
  const ariaSort = !sortable ? undefined : sortDirection === "asc" ? "ascending" : sortDirection === "desc" ? "descending" : "none";
  const Icon = sortDirection === "asc" ? ArrowUp : sortDirection === "desc" ? ArrowDown : ArrowUpDown;
  return (
    <th
      data-slot="table-head"
      scope={scope}
      aria-sort={ariaSort}
      className={cn(
        "h-10 border-b border-line px-3.5 align-middle text-caption font-strong uppercase tracking-[0.06em] whitespace-nowrap text-ink-3",
        alignClass[align],
        sortable && "p-0",
        className,
      )}
      {...props}
    >
      {sortable ? (
        <button
          type="button"
          onClick={onSort}
          className={cn(
            "inline-flex h-10 w-full items-center gap-1.5 px-3.5 uppercase tracking-[0.06em] hover:text-ink focus-visible:focus-ring-inset",
            align === "right" && "flex-row-reverse text-right",
            align === "center" && "justify-center",
            sortDirection && "text-ink",
          )}
        >
          <span>{children}</span>
          <Icon aria-hidden className={cn("size-3.5", !sortDirection && "opacity-50")} />
        </button>
      ) : (
        children
      )}
    </th>
  );
}

export interface TableCellProps extends ComponentProps<"td"> {
  align?: "left" | "center" | "right";
  /** Tabular numbers, right aligned. */
  numeric?: boolean;
}

export function TableCell({ className, align, numeric, ...props }: TableCellProps) {
  return (
    <td
      data-slot="table-cell"
      className={cn(
        "border-b border-line px-3.5 py-2.75 align-middle",
        numeric && "text-right tabular",
        align && alignClass[align],
        className,
      )}
      {...props}
    />
  );
}

export function TableCaption({ className, ...props }: ComponentProps<"caption">) {
  return <caption data-slot="table-caption" className={cn("px-3.5 py-2.5 text-left text-small text-ink-3", className)} {...props} />;
}
