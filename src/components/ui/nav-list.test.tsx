import { describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import { House, Users } from "lucide-react";
import { renderUI } from "../test/render";
import { findActiveHref, NavList } from "./nav-list";
import type { NavGroup } from "./nav-types";

vi.mock("next/navigation", () => ({ usePathname: () => "/teach/classes" }));

const groups: NavGroup[] = [
  {
    items: [
      { label: "Dashboard", href: "/teach", icon: "house" },
      { label: "Classes", href: "/teach/classes", badge: 7 },
      { label: "Class settings", href: "/teach/classes/settings" },
    ],
  },
  { label: "People", items: [{ label: "Students", href: "/teach/students", icon: <Users aria-hidden />, badge: 3, badgeTone: "danger" }] },
];

describe("NavList", () => {
  it("marks only the longest matching item as current", () => {
    renderUI(<NavList groups={groups} pathname="/teach/classes/settings/bot" iconMap={{ house: House }} />);
    const current = screen.getAllByRole("link").filter((l) => l.getAttribute("aria-current") === "page");
    expect(current).toHaveLength(1);
    expect(current[0]).toHaveTextContent("Class settings");
  });

  it("uses usePathname when no pathname is given", () => {
    renderUI(<NavList groups={groups} />);
    expect(screen.getByRole("link", { name: /Classes/ })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: /Dashboard/ })).not.toHaveAttribute("aria-current");
  });

  it("labels the nav and groups, shows badges and resolves icon names", () => {
    const { container } = renderUI(<NavList groups={groups} pathname="/teach" label="Teacher" iconMap={{ house: House }} />);
    expect(screen.getByRole("navigation", { name: "Teacher" })).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "People" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Students/ })).toHaveTextContent("3");
    expect(screen.getByRole("link", { name: /Dashboard/ })).toHaveAttribute("aria-current", "page");
    expect(container.querySelectorAll("svg").length).toBeGreaterThanOrEqual(2);
  });

  it("collapsed mode keeps accessible names", () => {
    renderUI(<NavList groups={groups} pathname="/teach" collapsed />);
    expect(screen.getByRole("link", { name: "Classes (7)" })).toBeInTheDocument();
  });

  it("findActiveHref ignores unrelated prefixes", () => {
    expect(findActiveHref(groups, "/teach/classesX")).toBe("/teach");
    expect(findActiveHref(groups, "/learn")).toBeNull();
  });
});
