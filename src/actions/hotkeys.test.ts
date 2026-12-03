import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { go } from "@/app/nav";
import { useUi } from "@/app/stores";
import { installHotkeys } from "./hotkeys";
import { define, setOverrides } from "./registry";

const press = (key: string, init: KeyboardEventInit = {}, target: EventTarget = window) =>
  target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init }));

describe("hotkeys", () => {
  let off: () => void;
  const hits: string[] = [];
  beforeEach(() => {
    hits.length = 0;
    go({ section: "settings" }, { replace: true });
    define(
      {
        id: "t.plain",
        title: "Plain",
        group: "App",
        keys: ["q"],
        scope: "global",
        run: () => hits.push("plain"),
      },
      {
        id: "t.mod",
        title: "Mod",
        group: "App",
        keys: ["mod+j"],
        scope: "global",
        allowInInput: true,
        run: () => hits.push("mod"),
      },
      {
        id: "t.seq",
        title: "Sequence",
        group: "App",
        keys: ["z w"],
        scope: "global",
        run: () => hits.push("seq"),
      },
      {
        id: "t.list",
        title: "List only",
        group: "List",
        keys: ["p"],
        scope: "list",
        run: () => hits.push("list"),
      },
    );
    off = installHotkeys();
  });
  afterEach(() => {
    off();
    setOverrides({});
    useUi.getState().close();
  });

  it("runs a global action and prevents the default", () => {
    const allowed = press("q");
    expect(hits).toEqual(["plain"]);
    expect(allowed).toBe(false);
  });

  it("ignores plain keys while typing but allows ones marked for inputs", () => {
    const input = document.createElement("input");
    document.body.appendChild(input);
    press("q", {}, input);
    press("j", { ctrlKey: true }, input);
    expect(hits).toEqual(["mod"]);
    input.remove();
  });

  it("handles two-key sequences", () => {
    press("z");
    press("w");
    expect(hits).toEqual(["seq"]);
  });

  it("only runs list actions on list screens", () => {
    press("p");
    expect(hits).toEqual([]);
    go({ section: "inbox" }, { replace: true });
    press("p");
    expect(hits).toEqual(["list"]);
  });

  it("respects rebinding", () => {
    setOverrides({ "t.plain": "b" });
    press("q");
    press("b");
    expect(hits).toEqual(["plain"]);
  });

  it("stays quiet while an overlay is open", () => {
    useUi.getState().open("shortcuts");
    press("q");
    expect(hits).toEqual([]);
  });

  it("does not swallow keys nobody handles", () => {
    const spy = vi.fn();
    window.addEventListener("keydown", spy);
    const allowed = press("F7");
    expect(allowed).toBe(true);
    window.removeEventListener("keydown", spy);
  });
});
