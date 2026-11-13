import { describe, expect, it } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import { renderUI } from "../test/render";
import { InfoTip } from "./info-tip";

const TEXT = "Submissions waiting for a mark. Oldest first.";

describe("InfoTip", () => {
  it("opens on tap/click and closes on Escape", async () => {
    const { user } = renderUI(<InfoTip label="About Work to grade">{TEXT}</InfoTip>);
    const button = screen.getByRole("button", { name: "About Work to grade" });
    await user.click(button);
    expect(await screen.findByText(TEXT)).toBeInTheDocument();
    expect(button).toHaveAttribute("aria-expanded", "true");
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByText(TEXT)).not.toBeInTheDocument());
  });

  it("opens on keyboard focus and describes the button", async () => {
    const { user } = renderUI(
      <>
        <button type="button">Before</button>
        <InfoTip label="About Work to grade">{TEXT}</InfoTip>
      </>,
    );
    await user.tab();
    await user.tab();
    const button = screen.getByRole("button", { name: "About Work to grade" });
    expect(button).toHaveFocus();
    expect(await screen.findByText(TEXT)).toBeInTheDocument();
    expect(button).toHaveAccessibleDescription(TEXT);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByText(TEXT)).not.toBeInTheDocument());
  });

  it("shows a Learn more link", async () => {
    const { user } = renderUI(
      <InfoTip label="About marks" learnMoreHref="/help/marks">
        {TEXT}
      </InfoTip>,
    );
    await user.click(screen.getByRole("button", { name: "About marks" }));
    expect(await screen.findByRole("link", { name: "Learn more" })).toHaveAttribute("href", "/help/marks");
  });
});
