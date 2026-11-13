import { describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import { renderUI } from "../test/render";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./tabs";

function Example({ onValueChange }: { onValueChange?: (v: string) => void }) {
  return (
    <Tabs defaultValue="summary" onValueChange={onValueChange}>
      <TabsList aria-label="Class">
        <TabsTrigger value="summary">Summary</TabsTrigger>
        <TabsTrigger value="transcript">Transcript</TabsTrigger>
        <TabsTrigger value="questions" count={3}>
          Questions
        </TabsTrigger>
      </TabsList>
      <TabsContent value="summary">Summary panel</TabsContent>
      <TabsContent value="transcript">Transcript panel</TabsContent>
      <TabsContent value="questions">Questions panel</TabsContent>
    </Tabs>
  );
}

describe("Tabs", () => {
  it("moves between tabs with arrow keys and activates them", async () => {
    const onValueChange = vi.fn();
    const { user } = renderUI(<Example onValueChange={onValueChange} />);
    expect(screen.getByRole("tabpanel")).toHaveTextContent("Summary panel");
    await user.tab();
    expect(screen.getByRole("tab", { name: "Summary" })).toHaveFocus();
    await user.keyboard("{ArrowRight}");
    expect(screen.getByRole("tab", { name: "Transcript" })).toHaveFocus();
    expect(screen.getByRole("tab", { name: "Transcript" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tabpanel")).toHaveTextContent("Transcript panel");
    expect(onValueChange).toHaveBeenLastCalledWith("transcript");
    await user.keyboard("{End}");
    expect(screen.getByRole("tab", { name: /Questions/ })).toHaveFocus();
    await user.keyboard("{ArrowRight}");
    expect(screen.getByRole("tab", { name: "Summary" })).toHaveFocus();
  });

  it("activates on click and shows counts", async () => {
    const { user } = renderUI(<Example />);
    await user.click(screen.getByRole("tab", { name: /Questions/ }));
    expect(screen.getByRole("tab", { name: /Questions/ })).toHaveTextContent("3");
    expect(screen.getByRole("tabpanel")).toHaveTextContent("Questions panel");
  });
});
