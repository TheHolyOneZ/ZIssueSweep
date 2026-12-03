import { describe, expect, it } from "vitest";
import { buildReplyPrefix, REPLY_MARKER, stripReplyMarker } from "./reply";

describe("reply quoting", () => {
  it("quotes the comment, drops nested quotes and mentions the author", () => {
    const prefix = buildReplyPrefix({
      commentId: "c1",
      author: "mira",
      quote: "> older quote\nThe actual point.\n\nSecond line.",
    });
    expect(prefix).toBe("> The actual point.\n>\n> Second line.\n\n@mira ");
  });

  it("strips a trailing reply marker", () => {
    expect(stripReplyMarker(`Thanks!\n\n${REPLY_MARKER("IC_1")}`)).toBe("Thanks!");
  });

  it("clips long quotes", () => {
    const prefix = buildReplyPrefix({ commentId: null, author: null, quote: "x".repeat(900) }, 100);
    expect(prefix.endsWith("…")).toBe(true);
    expect(prefix.length).toBeLessThan(110);
  });
});
