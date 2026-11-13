import { describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import { renderUI } from "../test/render";
import { initials } from "./avatar";
import { Chip } from "./chip";
import { DifficultyBadge, DifficultyPicker } from "./difficulty-badge";
import { meterBand } from "./meter";
import { ProgressBar } from "./progress-bar";
import { Stat } from "./stat";
import { ErrorState } from "./error-state";

describe("Chip", () => {
  it("toggles with aria-pressed and removes with a labelled button", async () => {
    const onClick = vi.fn();
    const onRemove = vi.fn();
    const { user } = renderUI(
      <Chip selected onClick={onClick} onRemove={onRemove}>
        DSA Batch 7
      </Chip>,
    );
    const toggle = screen.getByRole("button", { name: "DSA Batch 7" });
    expect(toggle).toHaveAttribute("aria-pressed", "true");
    await user.click(toggle);
    expect(onClick).toHaveBeenCalledOnce();
    await user.click(screen.getByRole("button", { name: "Remove DSA Batch 7" }));
    expect(onRemove).toHaveBeenCalledOnce();
  });
});

describe("DifficultyBadge / DifficultyPicker", () => {
  it("has screen-reader text even when compact", () => {
    renderUI(<DifficultyBadge level="hard" compact />);
    expect(screen.getByText(/Difficulty:/).parentElement).toHaveTextContent("Difficulty: Hard");
  });

  it("moves selection with arrow keys", async () => {
    const onChange = vi.fn();
    const { user } = renderUI(<DifficultyPicker value="easy" onValueChange={onChange} />);
    screen.getByRole("radio", { name: /Easy/ }).focus();
    await user.keyboard("{ArrowRight}");
    expect(onChange).toHaveBeenCalledWith("medium");
  });
});

describe("helpers", () => {
  it("initials", () => {
    expect(initials("Priya Sharma")).toBe("PS");
    expect(initials("aarav")).toBe("A");
    expect(initials("  Diya  K  Rao ")).toBe("DR");
  });

  it("meterBand", () => {
    expect(meterBand(40, { low: 60, high: 85 })).toBe("bad");
    expect(meterBand(70, { low: 60, high: 85 })).toBe("ok");
    expect(meterBand(90, { low: 60, high: 85 })).toBe("good");
    expect(meterBand(2, { low: 3, high: 6, optimum: "low" })).toBe("good");
    expect(meterBand(8, { low: 3, high: 6, optimum: "low" })).toBe("bad");
  });
});

describe("ProgressBar", () => {
  it("exposes progressbar semantics", () => {
    renderUI(<ProgressBar label="Marks so far" value={48} max={58} showValue />);
    const bar = screen.getByRole("progressbar", { name: "Marks so far" });
    expect(bar).toHaveAttribute("aria-valuenow", "48");
    expect(bar).toHaveAttribute("aria-valuemax", "58");
  });
});

describe("Stat", () => {
  it("renders label, value and delta direction for screen readers", () => {
    renderUI(<Stat label="Work to grade" value={3} delta={{ value: "2", direction: "down", positiveIs: "down" }} />);
    expect(screen.getByText("Work to grade")).toBeInTheDocument();
    expect(screen.getByText("3")).toBeInTheDocument();
    expect(screen.getByText(/Down/)).toBeInTheDocument();
  });
});

describe("ErrorState", () => {
  it("calls onRetry", async () => {
    const onRetry = vi.fn();
    const { user } = renderUI(<ErrorState onRetry={onRetry} />);
    expect(screen.getByRole("alert")).toHaveTextContent("Something went wrong");
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalledOnce();
  });
});
