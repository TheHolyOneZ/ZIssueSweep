import { describe, expect, it } from "vitest";
import { DEFAULTS, parseHash, toHash } from "./nav";

describe("hash routes", () => {
  it("round-trips a route through the hash", () => {
    const route = { ...DEFAULTS.inbox, lens: "mentioned" as const, q: "label:bug repo:lumen", item: 42 };
    expect(parseHash(toHash(route))).toEqual(route);
  });

  it("leaves defaults out of the hash", () => {
    expect(toHash(DEFAULTS.pulls)).toBe("#/pulls");
  });

  it("falls back to the inbox for unknown sections and lenses", () => {
    const r = parseHash("#/nowhere?lens=bogus&item=abc");
    expect(r.section).toBe("inbox");
    expect(r.lens).toBe("open");
    expect(r.item).toBeNull();
  });
});
