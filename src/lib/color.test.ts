import { describe, expect, it } from "vitest";
import { normalizeHex, readableOn, repoHue } from "./color";

describe("color helpers", () => {
  it("normalizes hex", () => {
    expect(normalizeHex("#FFF")).toBe("ffffff");
    expect(normalizeHex("d73a4a")).toBe("d73a4a");
    expect(normalizeHex("bad")).toBe("bbaadd");
    expect(normalizeHex("zz")).toBe("ededed");
  });

  it("picks readable text", () => {
    expect(readableOn("ffffff")).toBe("#0b0c0f");
    expect(readableOn("000000")).toBe("#ffffff");
  });

  it("gives stable repo hues", () => {
    expect(repoHue("Zed/App")).toBe(repoHue("zed/app"));
    expect(repoHue("a/b")).toBeGreaterThanOrEqual(0);
    expect(repoHue("a/b")).toBeLessThan(360);
  });
});
