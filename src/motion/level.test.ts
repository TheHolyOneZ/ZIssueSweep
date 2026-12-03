import { describe, expect, it } from "vitest";
import { dur, flourish, moving, useMotion } from "./level";

describe("motion levels", () => {
  it("scales and gates animation by level", () => {
    useMotion.setState({ systemReduce: false });
    useMotion.getState().setSetting("full");
    expect(dur(1)).toBe(1);
    expect(flourish()).toBe(true);
    useMotion.getState().setSetting("calm");
    expect(dur(1)).toBeCloseTo(0.6);
    expect(flourish()).toBe(false);
    useMotion.getState().setSetting("off");
    expect(dur(1)).toBe(0);
    expect(moving()).toBe(false);
  });

  it("treats the system's reduce-motion as calm", () => {
    useMotion.setState({ systemReduce: true });
    useMotion.getState().setSetting("full");
    expect(useMotion.getState().level).toBe("calm");
  });
});
