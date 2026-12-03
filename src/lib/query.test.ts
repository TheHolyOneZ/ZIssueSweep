import { describe, expect, it } from "vitest";
import vectors from "../../crates/zis-query/query-vectors.json";
import { cursorToken, toggleToken, tokenize } from "./query";

describe("tokenize", () => {
  for (const v of vectors) {
    it(`matches the Rust lexer for ${JSON.stringify(v.input)}`, () => {
      expect(tokenize(v.input)).toEqual(v.tokens);
    });
  }
});

describe("toggleToken", () => {
  it("adds and removes a token", () => {
    expect(toggleToken("crash", "is:unread")).toBe("crash is:unread");
    expect(toggleToken("crash is:unread", "is:unread")).toBe("crash");
  });
});

describe("cursorToken", () => {
  it("finds the qualifier under the caret", () => {
    expect(cursorToken("repo:zb", 7)).toMatchObject({ key: "repo", partial: "zb", start: 0 });
    expect(cursorToken("foo la", 6)).toMatchObject({ key: null, partial: "la", start: 4 });
  });
});
