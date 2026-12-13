import { describe, expect, it } from "vitest";
import { draftKey, joinDraft, useDrafts } from "./stores";

describe("text that comes back", () => {
  it("goes in front of what's been typed since, once", () => {
    expect(joinDraft("First", "")).toBe("First");
    expect(joinDraft("First", "Second")).toBe("First\n\nSecond");
    expect(joinDraft("First", "First\n\nSecond")).toBe("First\n\nSecond");
  });

  it("lands in that issue's draft", () => {
    const key = draftKey(7);
    useDrafts.getState().set(key, "Typed later");
    useDrafts.getState().giveBack(key, "Refused");
    expect(useDrafts.getState().drafts[key]).toBe("Refused\n\nTyped later");
    expect(useDrafts.getState().drafts[draftKey(8)]).toBeUndefined();
  });
});
