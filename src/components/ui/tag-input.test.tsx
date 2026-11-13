import { describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import { renderUI } from "../test/render";
import { NumberInput } from "./number-input";
import { TagInput } from "./tag-input";

describe("TagInput", () => {
  it("adds on Enter and comma, dedupes, validates and removes with Backspace", async () => {
    const onValueChange = vi.fn();
    const { user } = renderUI(
      <TagInput aria-label="Emails" onValueChange={onValueChange} validate={(t) => (t.includes("@") ? null : `${t} isn't an email.`)} />,
    );
    const input = screen.getByRole("textbox", { name: "Emails" });
    await user.type(input, "a@x.in{Enter}b@x.in,");
    expect(onValueChange).toHaveBeenLastCalledWith(["a@x.in", "b@x.in"]);

    await user.type(input, "A@X.IN{Enter}");
    expect(screen.getByRole("alert")).toHaveTextContent("already added");

    await user.clear(input);
    await user.type(input, "nope{Enter}");
    expect(screen.getByRole("alert")).toHaveTextContent("nope isn't an email.");

    await user.clear(input);
    await user.keyboard("{Backspace}");
    expect(onValueChange).toHaveBeenLastCalledWith(["a@x.in"]);
  });
});

describe("NumberInput", () => {
  it("steps with buttons and arrow keys and clamps on blur", async () => {
    const onValueChange = vi.fn();
    const { user } = renderUI(<NumberInput aria-label="Marks" defaultValue={5} min={0} max={10} onValueChange={onValueChange} />);
    const input = screen.getByRole("spinbutton", { name: "Marks" });
    await user.click(screen.getByRole("button", { name: "Increase" }));
    expect(onValueChange).toHaveBeenLastCalledWith(6);
    await user.click(input);
    await user.keyboard("{ArrowDown}{ArrowDown}");
    expect(onValueChange).toHaveBeenLastCalledWith(4);
    await user.clear(input);
    await user.type(input, "42");
    await user.tab();
    expect(onValueChange).toHaveBeenLastCalledWith(10);
    expect(input).toHaveValue("10");
  });
});
