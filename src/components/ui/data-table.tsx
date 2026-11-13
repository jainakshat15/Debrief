"use client";

import { useMemo, useState, type CSSProperties, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { MoreHorizontal } from "lucide-react";
import { cn } from "./cn";
import { Button } from "./button";
import { Checkbox } from "./checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "./dropdown-menu";
import { EmptyState } from "./empty-state";
import { ErrorState } from "./error-state";
import { IconButton } from "./icon-button";
import { Skeleton } from "./skeleton";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableContainer,
  TableHead,
  TableHeader,
  TableRow,
  type SortDirection,
} from "./table";
import { useIsPhone } from "./use-media-query";

export type SortValue = string | number | boolean | Date | null | undefined;

export interface ColumnDef<T> {
  id: string;
  header: ReactNode;
  cell: (row: T, index: number) => ReactNode;
  /** Value used for client-side sorting. Providing it makes the column sortable. */
  sortValue?: (row: T) => SortValue;
  /** Mark sortable without `sortValue` (server sorting with `manualSorting`). */
  sortable?: boolean;
  align?: "left" | "center" | "right";
  /** CSS width of the column (desktop table). */
  width?: string | number;
  /** Leave the column out of the automatic phone card. */
  hideOnMobile?: boolean;
  /** Label in the automatic phone card (defaults to `header` when it is a string). */
  mobileLabel?: string;
  /** Render the cell as a row header (`<th scope="row">`). Defaults to true for the first column. */
  rowHeader?: boolean;
  headerClassName?: string;
  cellClassName?: string;
}

export interface SortState {
  columnId: string;
  direction: SortDirection;
}

export interface RowAction<T> {
  label: string;
  icon?: ReactNode;
  onSelect: (row: T) => void;
  tone?: "default" | "danger";
  disabled?: boolean;
}

export interface DataTableErrorState {
  title?: string;
  description?: ReactNode;
  onRetry?: () => void;
}

export interface DataTableProps<T> {
  data: readonly T[];
  columns: readonly ColumnDef<T>[];
  getRowId: (row: T) => string;
  /** Describes the table for screen readers. */
  caption?: ReactNode;
  /** Keep the caption for screen readers only. */
  captionHidden?: boolean;

  /** Controlled sort. Pass `null` for unsorted. */
  sort?: SortState | null;
  defaultSort?: SortState | null;
  onSortChange?: (sort: SortState | null) => void;
  /** The parent sorts the data (e.g. on the server); the table only reports sort changes. */
  manualSorting?: boolean;

  /** Show row checkboxes and a select-all checkbox. */
  selectable?: boolean;
  selectedIds?: readonly string[];
  defaultSelectedIds?: readonly string[];
  onSelectionChange?: (ids: string[]) => void;
  isRowSelectable?: (row: T) => boolean;
  /** Toolbar shown while rows are selected (e.g. "Share with batch"). */
  bulkActions?: (selectedRows: T[]) => ReactNode;

  /** Per-row menu items shown in a "More actions" menu. */
  rowActions?: (row: T) => RowAction<T>[];
  onRowClick?: (row: T) => void;
  /** Accessible name for a row (used by checkboxes and action menus). Defaults to the row id. */
  getRowLabel?: (row: T) => string;

  loading?: boolean;
  loadingRows?: number;
  error?: DataTableErrorState | null;
  /** Shown when there are no rows. Say what to do next. */
  emptyState?: ReactNode;

  /** Keep the header visible while the table body scrolls (use with `maxHeight`). */
  stickyHeader?: boolean;
  maxHeight?: CSSProperties["maxHeight"];
  /** Keep the first column in place while scrolling sideways on handhelds. */
  stickyFirstColumn?: boolean;

  /** Custom phone card for a row (under 640px). Defaults to label/value pairs from the columns. */
  mobileCard?: (row: T, index: number) => ReactNode;
  className?: string;
}

function compareValues(a: SortValue, b: SortValue): number {
  const empty = (v: SortValue) => v === null || v === undefined || v === "";
  if (empty(a) && empty(b)) return 0;
  if (empty(a)) return 1;
  if (empty(b)) return -1;
  const av = a instanceof Date ? a.getTime() : a;
  const bv = b instanceof Date ? b.getTime() : b;
  if (typeof av === "string" && typeof bv === "string") {
    return av.localeCompare(bv, undefined, { numeric: true, sensitivity: "base" });
  }
  return Number(av) - Number(bv);
}

function useControllable<V>(controlled: V | undefined, initial: V, onChange?: (v: V) => void): [V, (v: V) => void] {
  const [inner, setInner] = useState<V>(initial);
  const value = controlled !== undefined ? controlled : inner;
  const set = (v: V) => {
    if (controlled === undefined) setInner(v);
    onChange?.(v);
  };
  return [value, set];
}

const INTERACTIVE = "button, a, input, select, textarea, label, [role='checkbox'], [role='menuitem'], [data-row-ignore]";

function isFromInteractive(e: MouseEvent | KeyboardEvent): boolean {
  const target = e.target;
  if (!(target instanceof Element)) return false;
  const hit = target.closest(INTERACTIVE);
  return hit !== null && hit !== e.currentTarget;
}

function columnLabel<T>(col: ColumnDef<T>): string {
  if (col.mobileLabel) return col.mobileLabel;
  return typeof col.header === "string" ? col.header : col.id;
}

/**
 * Data table with sorting, selection, row actions and empty/loading/error states.
 * Under 640px rows become stacked cards.
 */
export function DataTable<T>({
  data,
  columns,
  getRowId,
  caption,
  captionHidden = false,
  sort: sortProp,
  defaultSort = null,
  onSortChange,
  manualSorting = false,
  selectable = false,
  selectedIds: selectedProp,
  defaultSelectedIds = [],
  onSelectionChange,
  isRowSelectable,
  bulkActions,
  rowActions,
  onRowClick,
  getRowLabel,
  loading = false,
  loadingRows = 5,
  error,
  emptyState,
  stickyHeader = false,
  maxHeight,
  stickyFirstColumn = false,
  mobileCard,
  className,
}: DataTableProps<T>) {
  const isPhone = useIsPhone();
  const [sort, setSort] = useControllable<SortState | null>(sortProp, defaultSort, onSortChange);
  const [selected, setSelected] = useControllable<readonly string[]>(
    selectedProp,
    defaultSelectedIds,
    onSelectionChange ? (ids) => onSelectionChange([...ids]) : undefined,
  );
  const selectedSet = useMemo(() => new Set(selected), [selected]);
  const labelOf = (row: T) => (getRowLabel ? getRowLabel(row) : getRowId(row));

  const rows = useMemo(() => {
    if (manualSorting || !sort) return data;
    const col = columns.find((c) => c.id === sort.columnId);
    const getValue = col?.sortValue;
    if (!getValue) return data;
    const dir = sort.direction === "asc" ? 1 : -1;
    return [...data]
      .map((row, i) => ({ row, i }))
      .sort((a, b) => compareValues(getValue(a.row), getValue(b.row)) * dir || a.i - b.i)
      .map(({ row }) => row);
  }, [data, columns, sort, manualSorting]);

  const selectableRows = useMemo(
    () => (selectable ? rows.filter((r) => (isRowSelectable ? isRowSelectable(r) : true)) : []),
    [rows, selectable, isRowSelectable],
  );
  const selectedCount = selectableRows.filter((r) => selectedSet.has(getRowId(r))).length;
  const allState: boolean | "indeterminate" =
    selectedCount === 0 ? false : selectedCount === selectableRows.length ? true : "indeterminate";

  const toggleSort = (col: ColumnDef<T>) => {
    const current = sort?.columnId === col.id ? sort.direction : null;
    const next: SortState | null =
      current === null ? { columnId: col.id, direction: "asc" } : current === "asc" ? { columnId: col.id, direction: "desc" } : null;
    setSort(next);
  };

  const toggleRow = (id: string, on: boolean) => {
    const next = new Set(selected);
    if (on) next.add(id);
    else next.delete(id);
    setSelected([...next]);
  };

  const toggleAll = () => {
    const ids = selectableRows.map(getRowId);
    if (allState === true) {
      const drop = new Set(ids);
      setSelected(selected.filter((id) => !drop.has(id)));
    } else {
      setSelected([...new Set([...selected, ...ids])]);
    }
  };

  const selectedRows = rows.filter((r) => selectedSet.has(getRowId(r)));
  const hasActions = typeof rowActions === "function";

  const actionsMenu = (row: T) => {
    if (!rowActions) return null;
    const actions = rowActions(row);
    if (actions.length === 0) return null;
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <IconButton label={`More actions for ${labelOf(row)}`} icon={<MoreHorizontal />} tooltip={false} size="sm" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {actions.map((action) => (
            <DropdownMenuItem
              key={action.label}
              icon={action.icon}
              tone={action.tone === "danger" ? "danger" : undefined}
              disabled={action.disabled}
              onSelect={() => action.onSelect(row)}
            >
              {action.label}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    );
  };

  const rowCheckbox = (row: T) => {
    const id = getRowId(row);
    const can = isRowSelectable ? isRowSelectable(row) : true;
    return (
      <Checkbox
        aria-label={`Select ${labelOf(row)}`}
        checked={selectedSet.has(id)}
        disabled={!can}
        onCheckedChange={(v) => toggleRow(id, v === true)}
      />
    );
  };

  const rowHandlers = (row: T) =>
    onRowClick
      ? {
          tabIndex: 0,
          onClick: (e: MouseEvent<HTMLElement>) => {
            if (!isFromInteractive(e)) onRowClick(row);
          },
          onKeyDown: (e: KeyboardEvent<HTMLElement>) => {
            if ((e.key === "Enter" || e.key === " ") && e.target === e.currentTarget) {
              e.preventDefault();
              onRowClick(row);
            }
          },
        }
      : {};

  const bulkBar =
    selectable && selectedRows.length > 0 ? (
      <div
        data-slot="data-table-bulk"
        className="flex flex-wrap items-center gap-2 rounded-md border border-accent bg-accent-soft px-3 py-2 text-small"
      >
        <span className="font-semibold text-accent-ink" aria-live="polite">
          {selectedRows.length} selected
        </span>
        <div className="flex flex-wrap items-center gap-2">{bulkActions?.(selectedRows)}</div>
        <Button variant="ghost" size="sm" className="ms-auto" onClick={() => setSelected([])}>
          Clear selection
        </Button>
      </div>
    ) : null;

  const visibleOnCard = columns.filter((c) => !c.hideOnMobile);

  let body: ReactNode;
  if (error) {
    body = (
      <ErrorState
        title={error.title ?? "We couldn't load this list"}
        description={error.description ?? "Check your connection and try again."}
        onRetry={error.onRetry}
      />
    );
  } else if (!loading && rows.length === 0) {
    body = emptyState ?? <EmptyState title="Nothing here yet" description="Items you add will show up here." />;
  } else if (isPhone) {
    body = (
      <ul data-slot="data-table-cards" aria-busy={loading || undefined} className="grid gap-2.5" aria-label={typeof caption === "string" ? caption : undefined}>
        {selectable && !loading && selectableRows.length > 0 && (
          <li className="flex items-center gap-2 px-1 text-small text-ink-2">
            <Checkbox aria-label="Select all" checked={allState} onCheckedChange={toggleAll} />
            <span aria-hidden>Select all</span>
          </li>
        )}
        {loading
          ? Array.from({ length: loadingRows }, (_, i) => (
              <li key={`sk-${i}`} className="grid gap-2 rounded-md border border-line bg-surface p-4">
                <Skeleton className="h-4 w-2/3" />
                <Skeleton className="h-3 w-full" />
                <Skeleton className="h-3 w-1/2" />
              </li>
            ))
          : rows.map((row, index) => {
              const id = getRowId(row);
              const isSel = selectedSet.has(id);
              const [head, ...rest] = visibleOnCard;
              return (
                <li
                  key={id}
                  data-slot="data-table-card"
                  data-state={isSel ? "selected" : undefined}
                  className={cn(
                    "relative grid gap-2 rounded-md border border-line bg-surface p-4 text-small",
                    isSel && "border-accent shadow-[0_0_0_1px_var(--accent)]",
                    onRowClick && "cursor-pointer focus-visible:focus-ring",
                  )}
                  {...rowHandlers(row)}
                >
                  {(selectable || hasActions) && (
                    <div className="absolute top-2 right-2 flex items-center gap-1">
                      {selectable && <span className="grid size-9 place-items-center">{rowCheckbox(row)}</span>}
                      {hasActions && actionsMenu(row)}
                    </div>
                  )}
                  <div className={cn((selectable || hasActions) && "pe-20")}>
                    {mobileCard ? (
                      mobileCard(row, index)
                    ) : (
                      <>
                        {head && <div className="text-body font-semibold text-ink">{head.cell(row, index)}</div>}
                        {rest.length > 0 && (
                          <dl className="mt-2 grid gap-1.5">
                            {rest.map((col) => (
                              <div key={col.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                                <dt className="text-caption font-strong tracking-[0.05em] text-ink-3 uppercase">{columnLabel(col)}</dt>
                                <dd className="min-w-0 text-right text-ink">{col.cell(row, index)}</dd>
                              </div>
                            ))}
                          </dl>
                        )}
                      </>
                    )}
                  </div>
                </li>
              );
            })}
      </ul>
    );
  } else {
    body = (
      <TableContainer stickyFirstColumn={stickyFirstColumn} style={maxHeight !== undefined ? { maxHeight } : undefined} className={cn(maxHeight !== undefined && "overflow-y-auto")}>
        <Table aria-busy={loading || undefined}>
          {caption && <TableCaption className={cn(captionHidden && "sr-only")}>{caption}</TableCaption>}
          <TableHeader className={cn(stickyHeader && "[&_th]:sticky [&_th]:top-0 [&_th]:z-(--z-raised) [&_th]:bg-surface-2")}>
            <TableRow>
              {selectable && (
                <TableHead className="w-11 px-3.5">
                  <span className="flex items-center">
                    <Checkbox aria-label="Select all" checked={allState} onCheckedChange={toggleAll} disabled={loading || selectableRows.length === 0} />
                  </span>
                </TableHead>
              )}
              {columns.map((col) => {
                const sortable = Boolean(col.sortValue) || Boolean(col.sortable);
                return (
                  <TableHead
                    key={col.id}
                    align={col.align}
                    style={col.width !== undefined ? { width: col.width } : undefined}
                    className={col.headerClassName}
                    sortDirection={sortable ? (sort?.columnId === col.id ? sort.direction : false) : undefined}
                    onSort={sortable ? () => toggleSort(col) : undefined}
                  >
                    {col.header}
                  </TableHead>
                );
              })}
              {hasActions && (
                <TableHead className="w-12">
                  <span className="sr-only">Actions</span>
                </TableHead>
              )}
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading
              ? Array.from({ length: loadingRows }, (_, i) => (
                  <TableRow key={`sk-${i}`}>
                    {selectable && (
                      <TableCell>
                        <Skeleton className="size-4" />
                      </TableCell>
                    )}
                    {columns.map((col) => (
                      <TableCell key={col.id}>
                        <Skeleton className="h-3.5 w-full max-w-40" />
                      </TableCell>
                    ))}
                    {hasActions && <TableCell />}
                  </TableRow>
                ))
              : rows.map((row, index) => {
                  const id = getRowId(row);
                  const isSel = selectedSet.has(id);
                  return (
                    <TableRow
                      key={id}
                      selected={isSel}
                      interactive={Boolean(onRowClick)}
                      aria-selected={selectable ? isSel : undefined}
                      className={cn(onRowClick && "focus-visible:focus-ring-inset")}
                      {...rowHandlers(row)}
                    >
                      {selectable && (
                        <TableCell className="w-11">
                          <span className="flex items-center">{rowCheckbox(row)}</span>
                        </TableCell>
                      )}
                      {columns.map((col, ci) => {
                        const isHeader = col.rowHeader ?? ci === 0;
                        const alignCls = col.align === "right" ? "text-right" : col.align === "center" ? "text-center" : "text-left";
                        if (isHeader) {
                          return (
                            <th
                              key={col.id}
                              scope="row"
                              className={cn("border-b border-line px-3.5 py-2.75 align-middle font-semibold text-ink", alignCls, col.cellClassName)}
                            >
                              {col.cell(row, index)}
                            </th>
                          );
                        }
                        return (
                          <TableCell key={col.id} align={col.align} className={col.cellClassName}>
                            {col.cell(row, index)}
                          </TableCell>
                        );
                      })}
                      {hasActions && <TableCell className="w-12 py-1 text-right">{actionsMenu(row)}</TableCell>}
                    </TableRow>
                  );
                })}
          </TableBody>
        </Table>
      </TableContainer>
    );
  }

  return (
    <div data-slot="data-table" className={cn("grid min-w-0 gap-2.5", className)}>
      {bulkBar}
      {body}
    </div>
  );
}
