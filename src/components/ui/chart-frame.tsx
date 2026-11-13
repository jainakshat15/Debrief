"use client";

import { useId, useState, type ReactNode } from "react";
import { Table as TableIcon, ChartColumn } from "lucide-react";
import { cn } from "./cn";
import { Button } from "./button";
import type { ChartTable } from "./chart-utils";
import { InfoTip } from "./info-tip";

export interface ChartFrameProps {
  title: ReactNode;
  description?: ReactNode;
  /** Short explanation behind an (i) icon: what is counted. */
  info?: ReactNode;
  /** The same data as a table: always available to screen readers, and shown with "Show as table". */
  table: ChartTable;
  /** Extra controls in the header (e.g. a range SegmentedControl). */
  actions?: ReactNode;
  /** Hide the visible title (keep it for assistive tech). */
  hideTitle?: boolean;
  children: ReactNode;
  className?: string;
}

/** Wraps a chart with its title, an accessible data table and a "Show as table" toggle. */
export function ChartFrame({ title, description, info, table, actions, hideTitle = false, children, className }: ChartFrameProps) {
  const [showTable, setShowTable] = useState(false);
  const tableId = useId();
  const titleId = useId();
  return (
    <figure data-slot="chart-frame" aria-labelledby={titleId} className={cn("m-0 grid min-w-0 gap-3", className)}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className={cn("grid min-w-0 gap-0.5", hideTitle && "sr-only")}>
          <figcaption id={titleId} className="flex items-center gap-1.5 text-h4 font-strong">
            {title}
            {info && <InfoTip label="About this chart">{info}</InfoTip>}
          </figcaption>
          {description && <p className="text-small text-ink-2">{description}</p>}
        </div>
        <div className="ms-auto flex flex-wrap items-center gap-2">
          {actions}
          <Button
            variant="ghost"
            size="sm"
            aria-expanded={showTable}
            aria-controls={tableId}
            iconLeft={showTable ? <ChartColumn aria-hidden /> : <TableIcon aria-hidden />}
            onClick={() => setShowTable((v) => !v)}
          >
            {showTable ? "Show chart" : "Show as table"}
          </Button>
        </div>
      </div>
      <div className={cn("min-w-0", showTable && "hidden")}>
        {children}
      </div>
      <div id={tableId} className={cn(showTable ? "overflow-x-auto rounded-md border border-line" : "sr-only")}>
        <table className="w-full border-collapse text-small">
          <thead className="bg-surface-2">
            <tr>
              {table.columns.map((c, i) => (
                <th key={`${c}-${i}`} scope="col" className={cn("border-b border-line px-3 py-2 text-caption font-strong tracking-[0.06em] text-ink-3 uppercase", i === 0 ? "text-left" : "text-right")}>
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.rows.map((row, ri) => (
              <tr key={ri} className="[&:last-child>*]:border-b-0">
                {row.map((cell, ci) =>
                  ci === 0 ? (
                    <th key={ci} scope="row" className="border-b border-line px-3 py-2 text-left font-semibold">
                      {cell}
                    </th>
                  ) : (
                    <td key={ci} className="border-b border-line px-3 py-2 text-right tabular">
                      {cell}
                    </td>
                  ),
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  );
}
