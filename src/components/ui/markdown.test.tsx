import { describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import { renderUI } from "../test/render";
import { Markdown, safeUrl } from "./markdown";

describe("Markdown", () => {
  it("does not render raw HTML or scripts", () => {
    const { container } = renderUI(
      <Markdown>{"Hello <script>alert(1)</script> <b>bold</b>\n\n<img src=x onerror=alert(1)>"}</Markdown>,
    );
    expect(container.querySelector("script")).toBeNull();
    expect(container.querySelector("b")).toBeNull();
    expect(container.querySelector("img")).toBeNull();
    expect(container.innerHTML).not.toContain("onerror");
  });

  it("strips javascript: links and keeps safe ones", () => {
    renderUI(<Markdown>{"[bad](javascript:alert(1)) [good](https://example.com) [rel](/learn/notes)"}</Markdown>);
    expect(screen.getByText("bad").closest("a")).toBeNull();
    const good = screen.getByRole("link", { name: /good/ });
    expect(good).toHaveAttribute("href", "https://example.com");
    expect(good).toHaveAttribute("target", "_blank");
    expect(good.getAttribute("rel")).toContain("noopener");
    expect(screen.getByRole("link", { name: "rel" })).toHaveAttribute("href", "/learn/notes");
  });

  it("renders GFM tables and code blocks", () => {
    renderUI(<Markdown>{"| Topic | Score |\n| --- | --- |\n| Graphs | 8 |\n\n```python\nprint(1)\n```"}</Markdown>);
    expect(screen.getByRole("table")).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Topic" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "Graphs" })).toBeInTheDocument();
    expect(screen.getByText("print(1)")).toBeInTheDocument();
    expect(screen.getByText("python")).toBeInTheDocument();
  });

  it("demotes headings by one level by default", () => {
    renderUI(<Markdown>{"# Summary"}</Markdown>);
    expect(screen.getByRole("heading", { level: 2, name: "Summary" })).toBeInTheDocument();
  });
});

describe("safeUrl", () => {
  it.each([
    ["javascript:alert(1)", ""],
    [" JaVaScRiPt:alert(1)", ""],
    ["data:text/html,hi", ""],
    ["vbscript:x", ""],
    ["//evil.com", ""],
    ["/\\evil.com", ""],
    ["/\t/evil.com", ""],
    ["https://a.b", "https://a.b"],
    ["mailto:a@b.c", "mailto:a@b.c"],
    ["#top", "#top"],
    ["notes/week-1", "notes/week-1"],
  ])("%s → %s", (input, out) => {
    expect(safeUrl(input)).toBe(out);
  });
});
