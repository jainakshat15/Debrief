import { describe, expect, it } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import { renderUI } from "../test/render";
import { Button } from "./button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "./dialog";

function Example() {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button>Schedule class</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Schedule a class</DialogTitle>
          <DialogDescription>Pick a batch and a time.</DialogDescription>
        </DialogHeader>
        <DialogBody>
          <label>
            Title <input />
          </label>
        </DialogBody>
        <DialogFooter>
          <Button variant="primary">Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

describe("Dialog", () => {
  it("opens, moves focus inside and is labelled by its title", async () => {
    const { user } = renderUI(<Example />);
    await user.click(screen.getByRole("button", { name: "Schedule class" }));
    const dialog = await screen.findByRole("dialog", { name: "Schedule a class" });
    expect(dialog).toHaveAccessibleDescription("Pick a batch and a time.");
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
  });

  it("closes on Escape and returns focus to the trigger", async () => {
    const { user } = renderUI(<Example />);
    const trigger = screen.getByRole("button", { name: "Schedule class" });
    await user.click(trigger);
    await screen.findByRole("dialog");
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(trigger).toHaveFocus();
  });

  it("closes with the close button", async () => {
    const { user } = renderUI(<Example />);
    await user.click(screen.getByRole("button", { name: "Schedule class" }));
    await screen.findByRole("dialog");
    await user.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("keeps focus trapped inside while tabbing", async () => {
    const { user } = renderUI(<Example />);
    await user.click(screen.getByRole("button", { name: "Schedule class" }));
    const dialog = await screen.findByRole("dialog");
    for (let i = 0; i < 5; i++) {
      await user.tab();
      expect(dialog.contains(document.activeElement)).toBe(true);
    }
  });
});
