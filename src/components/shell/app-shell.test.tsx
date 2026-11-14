import { screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { renderUI } from "../test/render";
import { AppShell } from "./app-shell";
import type { NavGroup, Workspace } from "./types";

vi.mock("next/navigation", () => ({
  usePathname: () => "/teach/students/stu_1",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

const nav: NavGroup[] = [
  {
    items: [
      { label: "Dashboard", href: "/teach", icon: "LayoutDashboard" },
      { label: "Classes", href: "/teach/classes", icon: "Video" },
      { label: "Calendar", href: "/teach/calendar", icon: "Calendar" },
      { label: "Messages", href: "/teach/messages", icon: "MessageSquare", badge: 4 },
      { label: "Library", href: "/teach/library", icon: "Library", badge: 2 },
      { label: "Students", href: "/teach/students", icon: "Users" },
    ],
  },
];

const workspaces: Workspace[] = [
  { id: "a", name: "Priya Sharma", type: "personal", role: "owner" },
  { id: "b", name: "BrightPath Academy", type: "institute", role: "teacher" },
];

function setup() {
  return renderUI(
    <AppShell variant="teacher" nav={nav} user={{ name: "Priya Sharma", email: "priya@example.com" }} workspace={workspaces[1]} workspaces={workspaces}>
      <h1>Students</h1>
    </AppShell>,
  );
}

describe("AppShell", () => {
  it("marks the longest matching nav item as current in the sidebar", () => {
    setup();
    const sidebar = screen.getByRole("complementary", { name: "Sidebar" });
    const current = within(sidebar).getByRole("link", { current: "page" });
    expect(current).toHaveTextContent("Students");
    expect(within(sidebar).getByRole("link", { name: /Dashboard/ })).not.toHaveAttribute("aria-current");
  });

  it("shows the first four pages in the tab bar plus More, and highlights More for later pages", () => {
    setup();
    const tabbar = screen.getByRole("navigation", { name: "Tabs" });
    const links = within(tabbar).getAllByRole("link");
    expect(links).toHaveLength(4);
    expect(links.map((l) => l.querySelector("span.truncate")?.textContent)).toEqual(["Dashboard", "Classes", "Calendar", "Messages"]);
    expect(links[3]).toHaveTextContent("(4)");
    const more = within(tabbar).getByRole("button", { name: /More/ });
    expect(more.className).toContain("text-accent-ink");
  });

  it("opens the More sheet with the remaining pages and the account section", async () => {
    const { user } = setup();
    await user.click(within(screen.getByRole("navigation", { name: "Tabs" })).getByRole("button", { name: /More/ }));
    const sheet = await screen.findByRole("dialog");
    expect(within(sheet).getByRole("link", { name: /Library/ })).toBeInTheDocument();
    expect(within(sheet).getByRole("link", { name: /Students/ })).toHaveAttribute("aria-current", "page");
    expect(within(sheet).getByText("priya@example.com")).toBeInTheDocument();
  });

  it("has a skip link to the main content", () => {
    setup();
    expect(screen.getByRole("link", { name: "Skip to content" })).toHaveAttribute("href", "#main");
    expect(screen.getByRole("main")).toHaveAttribute("id", "main");
  });
});
