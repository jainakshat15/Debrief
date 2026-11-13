import { describe, expect, it, vi } from "vitest";
import { screen, within } from "@testing-library/react";
import { renderUI } from "../test/render";
import { Combobox, type ComboboxOption } from "./combobox";
import { Field } from "./field";

const options: ComboboxOption[] = [
  { value: "dsa7", label: "DSA Batch 7" },
  { value: "jee3", label: "JEE Physics B3" },
  { value: "adv", label: "Advanced Algorithms", description: "Weekend batch" },
];

describe("Combobox", () => {
  it("opens, filters by typing and selects with the keyboard", async () => {
    const onValueChange = vi.fn();
    const { user } = renderUI(
      <Field label="Batch">
        <Combobox options={options} onValueChange={onValueChange} />
      </Field>,
    );
    const trigger = screen.getByRole("combobox", { name: /Batch/ });
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    await user.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "true");

    const search = screen.getByPlaceholderText("Search…");
    await user.type(search, "jee");
    const list = screen.getByRole("listbox");
    expect(within(list).getAllByRole("option")).toHaveLength(1);
    await user.keyboard("{Enter}");

    expect(onValueChange).toHaveBeenCalledWith("jee3");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(screen.getByRole("combobox")).toHaveTextContent("JEE Physics B3");
  });

  it("selects with a click and shows an empty message when nothing matches", async () => {
    const onValueChange = vi.fn();
    const { user } = renderUI(<Combobox aria-label="Batch" options={options} onValueChange={onValueChange} />);
    await user.click(screen.getByRole("combobox", { name: "Batch" }));
    await user.click(screen.getByRole("option", { name: /Advanced Algorithms/ }));
    expect(onValueChange).toHaveBeenCalledWith("adv");

    await user.click(screen.getByRole("combobox"));
    await user.type(screen.getByPlaceholderText("Search…"), "zzz");
    expect(screen.getByText("No matches")).toBeInTheDocument();
  });

  it("multi: adds several values as chips and removes them", async () => {
    const onValueChange = vi.fn();
    const { user } = renderUI(<Combobox multiple aria-label="Batches" options={options} onValueChange={onValueChange} />);
    await user.click(screen.getByRole("combobox", { name: "Batches" }));
    await user.click(screen.getByRole("option", { name: /DSA Batch 7/ }));
    await user.click(screen.getByRole("option", { name: /JEE Physics B3/ }));
    expect(onValueChange).toHaveBeenLastCalledWith(["dsa7", "jee3"]);
    // stays open in multi mode
    expect(screen.getByRole("listbox")).toBeInTheDocument();

    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("button", { name: "Remove DSA Batch 7" }));
    expect(onValueChange).toHaveBeenLastCalledWith(["jee3"]);
    expect(screen.queryByRole("button", { name: "Remove DSA Batch 7" })).not.toBeInTheDocument();
  });
});
