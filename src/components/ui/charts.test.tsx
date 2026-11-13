import { describe, expect, it } from "vitest";
import { screen, within } from "@testing-library/react";
import { renderUI } from "../test/render";
import { BarChart } from "./bar-chart";
import { DonutChart } from "./donut-chart";
import { LineChart } from "./line-chart";
import { Sparkline } from "./sparkline";
import { niceTicks } from "./chart-utils";

describe("charts", () => {
  it("bar chart exposes a summary and a fallback table, toggled visibly", async () => {
    const { user } = renderUI(
      <BarChart title="Attendance by batch" data={[{ label: "DSA 7", value: 92 }, { label: "JEE B3", value: 78 }]} />,
    );
    expect(screen.getByRole("img", { name: /Attendance by batch: DSA 7 92; JEE B3 78/ })).toBeInTheDocument();
    const table = screen.getByRole("table");
    expect(within(table).getByRole("rowheader", { name: "DSA 7" })).toBeInTheDocument();
    expect(within(table).getByRole("cell", { name: "78" })).toBeInTheDocument();
    expect(table.parentElement).toHaveClass("sr-only");

    const toggle = screen.getByRole("button", { name: "Show as table" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    await user.click(toggle);
    expect(screen.getByRole("button", { name: "Show chart" })).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("table").parentElement).not.toHaveClass("sr-only");
  });

  it("line chart table lists every x value per series", () => {
    renderUI(
      <LineChart
        title="Quiz average"
        series={[
          { id: "a", label: "DSA 7", points: [{ x: "W1", y: 60 }, { x: "W2", y: 70 }] },
          { id: "b", label: "JEE B3", points: [{ x: "W1", y: 50 }, { x: "W2", y: null }] },
        ]}
      />,
    );
    expect(screen.getByRole("img", { name: /DSA 7 from 60 \(W1\) to 70 \(W2\)/ })).toBeInTheDocument();
    const table = screen.getByRole("table");
    expect(within(table).getAllByRole("row")).toHaveLength(3);
    expect(within(table).getByRole("cell", { name: "–" })).toBeInTheDocument();
  });

  it("donut chart prints shares in its legend", () => {
    renderUI(<DonutChart title="Submissions" data={[{ label: "On time", value: 3 }, { label: "Late", value: 1 }]} />);
    expect(screen.getAllByText("75%").length).toBeGreaterThan(0);
    expect(screen.getByRole("img", { name: /On time 3 \(75%\), Late 1 \(25%\)/ })).toBeInTheDocument();
  });

  it("sparkline announces its range", () => {
    renderUI(<Sparkline values={[3, 5, 2, 8]} label="Attendance" />);
    expect(screen.getByRole("img", { name: "Attendance: from 3 to 8, lowest 2, highest 8" })).toBeInTheDocument();
  });

  it("computes nice ticks", () => {
    expect(niceTicks(92)).toEqual([0, 25, 50, 75, 100]);
    expect(niceTicks(0)).toEqual([0, 0.25, 0.5, 0.75, 1]);
    expect(niceTicks(10, -10)[0]).toBeLessThanOrEqual(-10);
  });
});
