import { describe, expect, it } from "vitest";
import { addDays, addMonths, eventsOnDay, layoutDayEvents, minutesFromMidnight, monthMatrix, sameDay, startOfWeek, weekDays } from "./calendar-utils";

const at = (d: number, h: number, m = 0) => new Date(2026, 10, d, h, m); // November 2026

describe("calendar-utils", () => {
  it("finds the start of the week (Monday default, Sunday optional)", () => {
    const sat = new Date(2026, 10, 14, 15);
    expect(startOfWeek(sat)).toEqual(new Date(2026, 10, 9));
    expect(startOfWeek(sat, 0)).toEqual(new Date(2026, 10, 8));
    expect(startOfWeek(new Date(2026, 10, 9))).toEqual(new Date(2026, 10, 9));
  });

  it("adds days and months across boundaries", () => {
    expect(addDays(new Date(2026, 10, 30), 1)).toEqual(new Date(2026, 11, 1));
    expect(addMonths(new Date(2026, 0, 31), 1)).toEqual(new Date(2026, 1, 28));
    expect(sameDay(at(3, 1), at(3, 23))).toBe(true);
    expect(sameDay(at(3, 1), at(4, 1))).toBe(false);
  });

  it("builds a month matrix of full weeks", () => {
    const weeks = monthMatrix(new Date(2026, 10, 14));
    expect(weeks.every((w) => w.length === 7)).toBe(true);
    expect(weeks[0]?.[0]).toEqual(new Date(2026, 9, 26)); // Monday before Nov 1 (a Sunday)
    const last = weeks[weeks.length - 1]?.[6];
    expect(last && last >= new Date(2026, 10, 30)).toBe(true);
    expect(weeks).toHaveLength(6);
  });

  it("lists the 7 days of a week", () => {
    const days = weekDays(new Date(2026, 10, 9));
    expect(days).toHaveLength(7);
    expect(days[6]).toEqual(new Date(2026, 10, 15));
  });

  it("computes minutes from midnight", () => {
    expect(minutesFromMidnight(at(1, 9, 30))).toBe(570);
  });

  it("returns events on a day including multi-day ones, sorted", () => {
    const events = [
      { id: "b", start: at(10, 14), end: at(10, 15) },
      { id: "a", start: at(10, 9), end: at(10, 10) },
      { id: "multi", start: at(9, 20), end: at(11, 8) },
      { id: "other", start: at(12, 9), end: at(12, 10) },
    ];
    expect(eventsOnDay(events, at(10, 0)).map((e) => e.id)).toEqual(["multi", "a", "b"]);
  });

  it("lays overlapping events side by side", () => {
    const events = [
      { id: "a", start: at(10, 9), end: at(10, 10) },
      { id: "b", start: at(10, 9, 30), end: at(10, 11) },
      { id: "c", start: at(10, 10), end: at(10, 10, 30) },
      { id: "d", start: at(10, 12), end: at(10, 13) },
    ];
    const laid = layoutDayEvents(events, at(10, 0));
    const byId = Object.fromEntries(laid.map((p) => [p.event.id, p]));
    expect(byId.a?.columns).toBe(2);
    expect(byId.b?.columns).toBe(2);
    expect(byId.a?.column).toBe(0);
    expect(byId.b?.column).toBe(1);
    expect(byId.c?.column).toBe(0); // reuses the column freed by "a"
    expect(byId.d?.columns).toBe(1);
    expect(byId.a?.startMin).toBe(540);
  });

  it("clamps events to the day and enforces a minimum height", () => {
    const laid = layoutDayEvents([{ id: "x", start: at(9, 22), end: at(10, 1) }, { id: "y", start: at(10, 5), end: at(10, 5) }], at(10, 0));
    expect(laid[0]?.startMin).toBe(0);
    expect(laid[0]?.endMin).toBe(60);
    expect(laid[1]?.endMin).toBe(300 + 20);
  });
});
