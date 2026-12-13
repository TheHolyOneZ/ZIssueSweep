import { describe, expect, it } from "vitest";
import { liveBudget, refillNote } from "./budget";

const now = Date.UTC(2026, 11, 13, 12, 0);

describe("the API budget", () => {
  it("counts as full once the hour is over", () => {
    const old = { remaining: 12, limit: 5000, resetAt: now - 1 };
    expect(liveBudget(old, now).remaining).toBe(5000);
    expect(refillNote(old, now)).toBe("Refills every hour");
  });

  it("says when it fills up again", () => {
    const rate = { remaining: 4914, limit: 5000, resetAt: now + 20 * 60_000 };
    expect(liveBudget(rate, now).remaining).toBe(4914);
    expect(refillNote(rate, now)).toMatch(/^Back to 5000 at .*20/);
  });
});
