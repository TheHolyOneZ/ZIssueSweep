import { describe, expect, it } from "vitest";
import { buildReplyPrefix, finalizeBody, quoteLines, stripReplyMarker } from "./reply";

describe("quote replies", () => {
  it("quotes every line", () => {
    expect(quoteLines("a\n\nb")).toBe("> a\n>\n> b");
  });

  it("builds a prefix with mention and drops nested quotes", () => {
    const prefix = buildReplyPrefix({
      commentId: "IC_1",
      author: "octo",
      quote: "> > old\nnew line\n\n<!-- zis:reply-to:IC_0 -->",
    });
    expect(prefix).toBe("> new line\n\n@octo ");
  });

  it("clips long quotes", () => {
    const prefix = buildReplyPrefix({ commentId: null, author: null, quote: "x".repeat(50) }, 10);
    expect(prefix).toBe(`> ${"x".repeat(10)}…`);
  });

  it("appends a single invisible marker", () => {
    const target = { commentId: "IC_9", author: "a", quote: "q" };
    const once = finalizeBody("hello", target, true);
    expect(once).toBe("hello\n\n<!-- zis:reply-to:IC_9 -->");
    expect(finalizeBody(once, target, true)).toBe(once);
    expect(finalizeBody("hello", target, false)).toBe("hello");
    expect(stripReplyMarker(once)).toBe("hello");
  });
});
