import { describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import { renderUI } from "../test/render";
import { humaniseStatus, resolveStatus, StatusBadge } from "./status-badge";

describe("StatusBadge", () => {
  it("maps known statuses regardless of case and separators", () => {
    expect(resolveStatus("LIVE").tone).toBe("danger");
    expect(resolveStatus("graded").label).toBe("Graded");
    expect(resolveStatus("over-due").tone).toBe("neutral");
    expect(resolveStatus("Overdue").tone).toBe("danger");
  });

  it("humanises unknown statuses with a neutral tone", () => {
    renderUI(<StatusBadge status="needs_review" />);
    const badge = screen.getByText("Needs review").closest("[data-slot=badge]");
    expect(badge).toHaveAttribute("data-status", "needs_review");
    expect(resolveStatus("needs_review").tone).toBe("neutral");
    expect(humaniseStatus("in-progress")).toBe("In progress");
  });

  it("applies overrides and custom labels", () => {
    renderUI(<StatusBadge status="ready" map={{ ready: { label: "Ready to share", tone: "accent" } }} />);
    expect(screen.getByText("Ready to share")).toBeInTheDocument();
    renderUI(<StatusBadge status="scheduled" label="Starts in 2 h" />);
    expect(screen.getByText("Starts in 2 h")).toBeInTheDocument();
  });
});
