import { describe, expect, it, vi } from "vitest";
import { act, screen, waitFor } from "@testing-library/react";
import { renderUI } from "../test/render";
import { Button } from "./button";
import { ConfirmDialog, ConfirmProvider, useConfirm } from "./confirm-dialog";

function deferred() {
  let resolve!: () => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("ConfirmDialog", () => {
  it("shows a loading state while the promise is pending and closes when it resolves", async () => {
    const d = deferred();
    const onConfirm = vi.fn(() => d.promise);
    const { user } = renderUI(
      <ConfirmDialog trigger={<Button>Delete quiz</Button>} title="Delete this quiz?" confirmLabel="Delete quiz" tone="danger" onConfirm={onConfirm} />,
    );
    await user.click(screen.getByRole("button", { name: "Delete quiz" }));
    const dialog = await screen.findByRole("alertdialog", { name: "Delete this quiz?" });
    const confirm = screen.getAllByRole("button", { name: "Delete quiz" }).find((b) => dialog.contains(b));
    expect(confirm).toBeDefined();
    await user.click(confirm!);
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(confirm).toBeDisabled();
    expect(confirm).toHaveAttribute("aria-busy", "true");
    expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
    await act(async () => d.resolve());
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
  });

  it("shows the error and stays open when the promise rejects", async () => {
    const onConfirm = vi.fn(() => Promise.reject(new Error("The quiz has attempts and can't be deleted.")));
    const { user } = renderUI(<ConfirmDialog open title="Delete this quiz?" confirmLabel="Delete quiz" onConfirm={onConfirm} />);
    await user.click(await screen.findByRole("button", { name: "Delete quiz" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("The quiz has attempts and can't be deleted.");
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Delete quiz" })).toBeEnabled();
  });

  it("closes on Cancel without confirming", async () => {
    const onConfirm = vi.fn();
    const { user } = renderUI(<ConfirmDialog trigger={<Button>Remove</Button>} title="Remove student?" confirmLabel="Remove student" onConfirm={onConfirm} />);
    await user.click(screen.getByRole("button", { name: "Remove" }));
    await user.click(await screen.findByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("useConfirm resolves true on confirm and false on cancel", async () => {
    const results: boolean[] = [];
    function Asker() {
      const confirm = useConfirm();
      return <Button onClick={async () => results.push(await confirm({ title: "Archive batch?", confirmLabel: "Archive" }))}>Ask</Button>;
    }
    const { user } = renderUI(
      <ConfirmProvider>
        <Asker />
      </ConfirmProvider>,
    );
    await user.click(screen.getByRole("button", { name: "Ask" }));
    await user.click(await screen.findByRole("button", { name: "Archive" }));
    await waitFor(() => expect(results).toEqual([true]));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: "Ask" }));
    await user.click(await screen.findByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(results).toEqual([true, false]));
  });
});
