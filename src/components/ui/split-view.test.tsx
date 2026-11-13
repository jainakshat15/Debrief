import { afterEach, describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import { mockViewport, renderUI } from "../test/render";
import { SplitView } from "./split-view";

const originalMatchMedia = window.matchMedia;
afterEach(() => {
  window.matchMedia = originalMatchMedia;
});

describe("SplitView", () => {
  it("shows both panes on desktop", () => {
    mockViewport(1440);
    renderUI(<SplitView list={<p>Conversations</p>} detail={<p>Thread</p>} hasSelection={false} emptyDetail={<p>Pick one</p>} />);
    expect(screen.getByText("Conversations")).toBeInTheDocument();
    expect(screen.getByText("Pick one")).toBeInTheDocument();
  });

  it("shows only the list on a phone when nothing is selected", () => {
    mockViewport(390);
    renderUI(<SplitView list={<p>Conversations</p>} detail={<p>Thread</p>} hasSelection={false} />);
    expect(screen.getByText("Conversations")).toBeInTheDocument();
    expect(screen.queryByText("Thread")).not.toBeInTheDocument();
  });

  it("shows only the detail with a back button on a phone when selected", async () => {
    mockViewport(390);
    const onBack = vi.fn();
    const { user } = renderUI(
      <SplitView list={<p>Conversations</p>} detail={<p>Thread</p>} hasSelection onBack={onBack} backLabel="All messages" />,
    );
    expect(screen.queryByText("Conversations")).not.toBeInTheDocument();
    expect(screen.getByText("Thread")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "All messages" }));
    expect(onBack).toHaveBeenCalledOnce();
  });
});
