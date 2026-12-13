import { describe, expect, it } from "vitest";
import {
  assetMarkdown,
  fileName,
  insertBlocks,
  MAX_BYTES,
  pendingTokens,
  refusalText,
  refuse,
  settle,
  uploadToken,
} from "./attach";

const file = (name: string, type = "", size = 10) => ({ name, type, size });
const mine = { host: "github.com", fullName: "acme/zbot", write: true };

describe("which files can go up", () => {
  it("takes images and videos where you can write", () => {
    expect(refuse(file("shot.PNG"), mine)).toBeNull();
    expect(refuse(file("clip.mov"), mine)).toBeNull();
    expect(refuse(file("image", "image/png"), mine)).toBeNull();
    expect(refuse(file("shot.png"), { ...mine, host: "acme.ghe.com" })).toBeNull();
  });

  it("says why when it can't", () => {
    expect(refuse(file("shot.png"), { ...mine, write: false })).toEqual({ why: "access", repo: "acme/zbot" });
    expect(refuse(file("shot.png"), { ...mine, host: "git.corp.example" })).toEqual({ why: "server" });
    expect(refuse(file("log.txt"), mine)).toEqual({ why: "type", name: "log.txt" });
    expect(refuse(file("big.png", "", MAX_BYTES + 1), mine)).toEqual({ why: "size", name: "big.png" });
    expect(refusalText({ why: "access", repo: "acme/zbot" })).toContain("acme/zbot");
  });

  it("names pasted images after their type", () => {
    expect(fileName(file("", "image/png"))).toBe("image.png");
    expect(fileName(file("shot.webp", "image/webp"))).toBe("shot.webp");
  });
});

describe("what ends up in the text", () => {
  it("writes images as Markdown and videos as a bare link", () => {
    expect(assetMarkdown("login [1].png", "https://x/1")).toBe("![login \\[1\\]](https://x/1)");
    expect(assetMarkdown("clip.mp4", "https://x/2")).toBe("https://x/2");
  });

  it("puts images on their own line at the caret", () => {
    const token = uploadToken("a.png");
    const out = insertBlocks("Look here\nand there", 9, [{ token, alone: false }]);
    expect(out.text).toBe(`Look here\n${token}\nand there`);
    expect(out.caret).toBe(`Look here\n${token}\n`.length);
    expect(insertBlocks("", 0, [{ token, alone: false }]).text).toBe(`${token}\n`);
  });

  it("gives videos a paragraph of their own", () => {
    const out = insertBlocks("Watch", 5, [{ token: "V", alone: true }]);
    expect(out.text).toBe("Watch\n\nV\n\n");
  });

  it("swaps the placeholder for the link, or drops it", () => {
    const a = uploadToken("a (1).png");
    const b = uploadToken("b].png");
    const text = `One\n${a}\n${b}\nTwo`;
    expect(pendingTokens(text)).toEqual([a, b]);
    const one = settle(text, a, "![a](https://x/1)");
    expect(one).toBe(`One\n![a](https://x/1)\n${b}\nTwo`);
    expect(settle(one, b, "")).toBe("One\n![a](https://x/1)\nTwo");
    expect(pendingTokens(settle(one, b, ""))).toEqual([]);
    expect(settle("gone", a, "x")).toBe("gone");
  });
});
