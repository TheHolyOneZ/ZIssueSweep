import { describe, expect, it } from "vitest";
import {
  activeFragment,
  buildFilter,
  parseQuery,
  toggleToken,
  tokenActive,
  tokenize,
  withoutToken,
  withToken,
} from "./filter-lang";

describe("filter language", () => {
  it("parses keys, negation, quotes and free text", () => {
    const { filter, text } = parseQuery(
      'repo:zed/app label:"good first issue" -label:wontfix is:unread is:open crash on boot sort:comments',
    );
    expect(filter.repos).toEqual(["zed/app"]);
    expect(filter.labels).toEqual(["good first issue"]);
    expect(filter.excludeLabels).toEqual(["wontfix"]);
    expect(filter.unreadOnly).toBe(true);
    expect(filter.state).toBe("open");
    expect(filter.sort).toBe("comments");
    expect(text).toBe("crash on boot");
  });

  it("supports comma lists and no: flags", () => {
    const { filter } = parseQuery("owner:acme,zed no:assignee no:label assignee:@me");
    expect(filter.owners).toEqual(["acme", "zed"]);
    expect(filter.noAssignee).toBe(true);
    expect(filter.noLabel).toBe(true);
    expect(filter.assignees).toEqual(["@me"]);
  });

  it("parses exclusions and new flags", () => {
    const { filter } = parseQuery("-assignee:@me -author:@me is:needs-reply no:comment");
    expect(filter.excludeAssignees).toEqual(["@me"]);
    expect(filter.excludeAuthors).toEqual(["@me"]);
    expect(filter.needsReply).toBe(true);
    expect(filter.noComments).toBe(true);
  });

  it("toggles tokens on and off and flips negation", () => {
    let q = toggleToken("", "assignee", "@me", true);
    expect(q).toBe("-assignee:@me");
    expect(tokenActive(q, "assignee", "@me", true)).toBe(true);
    q = toggleToken(q, "assignee", "@me");
    expect(q).toBe("assignee:@me");
    q = toggleToken(q, "assignee", "@me");
    expect(q).toBe("");
    q = toggleToken("crash no:label", "no", "label");
    expect(q).toBe("crash");
  });

  it("treats unknown keys as text", () => {
    const { filter } = parseQuery("http://x.y foo:bar");
    expect(filter.text).toBe("http://x.y foo:bar");
  });

  it("merges with a base filter", () => {
    const f = buildFilter({ lens: "open", repos: ["a/b"] }, "repo:c/d");
    expect(f.lens).toBe("open");
    expect(f.repos).toEqual(["a/b", "c/d"]);
  });

  it("adds and removes tokens", () => {
    let q = withToken("", "label", "bug");
    q = withToken(q, "label", "bug");
    expect(q).toBe("label:bug");
    q = withToken(q, "sort", "created");
    q = withToken(q, "sort", "oldest");
    expect(q).toBe("label:bug sort:oldest");
    q = withToken(q, "is", "open");
    q = withToken(q, "is", "closed");
    expect(q).toBe("label:bug sort:oldest is:closed");
    const token = tokenize(q)[0];
    expect(token).toBeDefined();
    if (token) expect(withoutToken(q, token)).toBe("sort:oldest is:closed");
    expect(withToken("", "label", "help wanted")).toBe('label:"help wanted"');
  });

  it("finds the fragment under the caret", () => {
    expect(activeFragment("repo:ze", 7)).toEqual({
      key: "repo",
      partial: "ze",
      start: 0,
      negated: false,
    });
    expect(activeFragment("crash -label:bu", 15)).toEqual({
      key: "label",
      partial: "bu",
      start: 6,
      negated: true,
    });
    expect(activeFragment("crash la", 8)).toEqual({
      key: null,
      partial: "la",
      start: 6,
      negated: false,
    });
  });
});
