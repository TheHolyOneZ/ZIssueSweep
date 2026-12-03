import { describe, expect, it } from "vitest";
import { arrange } from "./listPrefs";

const defs = ["open", "inbox", "today", "reply", "all"].map((id) => ({ id }));
const ids = (xs: { id: string }[]) => xs.map((x) => x.id);

describe("list order", () => {
  it("keeps the default order when nothing is saved", () => {
    expect(ids(arrange(defs, undefined))).toEqual(["open", "inbox", "today", "reply", "all"]);
  });

  it("follows the saved order", () => {
    expect(ids(arrange(defs, ["all", "reply", "today", "inbox", "open"]))).toEqual([
      "all",
      "reply",
      "today",
      "inbox",
      "open",
    ]);
  });

  it("puts a list the saved order doesn't know right after the list it follows by default", () => {
    expect(ids(arrange(defs, ["inbox", "open", "reply", "all"]))).toEqual([
      "inbox",
      "today",
      "open",
      "reply",
      "all",
    ]);
  });

  it("puts a new first list first and drops lists that no longer exist", () => {
    expect(ids(arrange(defs, ["inbox", "gone", "today", "reply", "all"]))).toEqual([
      "open",
      "inbox",
      "today",
      "reply",
      "all",
    ]);
  });
});
