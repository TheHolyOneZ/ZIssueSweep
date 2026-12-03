import { describe, expect, it } from "vitest";
import { addDays, dayAt, daysBetween, isDay, planLabel, startOfWeek, weekday } from "./day";

describe("local days", () => {
  it("adds days across month and year ends", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
  });

  it("counts whole days even across a daylight saving change", () => {
    expect(daysBetween("2026-03-28", "2026-03-30")).toBe(2);
    expect(daysBetween("2026-10-24", "2026-10-26")).toBe(2);
    expect(daysBetween("2026-12-05", "2026-12-02")).toBe(-3);
  });

  it("uses Monday as the first weekday", () => {
    expect(weekday("2026-12-07")).toBe(1);
    expect(weekday("2026-12-06")).toBe(7);
    expect(startOfWeek("2026-12-06")).toBe("2026-11-30");
    expect(startOfWeek("2026-12-07")).toBe("2026-12-07");
  });

  it("rejects days that don't exist", () => {
    expect(isDay("2026-02-29")).toBe(false);
    expect(isDay("2028-02-29")).toBe(true);
    expect(isDay("2026-1-5")).toBe(false);
  });

  it("puts a reminder at local wall-clock time", () => {
    const d = new Date(dayAt("2026-12-24", 9 * 60 + 30));
    expect([d.getDate(), d.getHours(), d.getMinutes()]).toEqual([24, 9, 30]);
  });

  it("labels a plan relative to today", () => {
    const base = "2026-12-02";
    expect(planLabel("2026-11-30", base)).toMatchObject({ text: "2 days late", tone: "late" });
    expect(planLabel("2026-12-01", base)).toMatchObject({ text: "1 day late", tone: "late" });
    expect(planLabel(base, base)).toMatchObject({ text: "Today", tone: "today" });
    expect(planLabel("2026-12-03", base)).toMatchObject({ text: "Tomorrow", tone: "soon" });
    expect(planLabel("2026-12-20", base).tone).toBe("later");
  });
});
