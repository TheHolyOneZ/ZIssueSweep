import { describe, expect, it } from "vitest";
import {
  activeFragment,
  buildFilter,
  effectiveState,
  parseQuery,
  parseRange,
  toggleToken,
  tokenActive,
  tokenize,
  withoutToken,
  withState,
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

  it("understands state aliases and lens defaults", () => {
    expect(parseQuery("is:all").filter.state).toBe("all");
    expect(parseQuery("is:any").filter.state).toBe("all");
    expect(parseQuery("is:open_closed").filter.state).toBe("all");
    expect(effectiveState("assigned", "")).toBe("open");
    expect(effectiveState("inbox", "")).toBe("all");
    expect(effectiveState("assigned", "is:closed")).toBe("closed");
    expect(withState("label:bug", "open", "closed")).toBe("label:bug is:closed");
    expect(withState("label:bug is:closed", "open", "open")).toBe("label:bug");
    expect(withState("is:open label:bug", "inbox", "all")).toBe("label:bug");
    expect(withState("is:unread is:closed", "open", "all")).toBe("is:unread is:all");
  });

  it("parses exclusions, reasons, milestones and ranges", () => {
    const { filter } = parseQuery(
      '-repo:zed/app -owner:acme reason:not-planned milestone:"v2 beta" no:milestone updated:<7d created:>2w closed:<1m comments:>5 reactions:>2 sort:least-updated',
    );
    expect(filter.excludeRepos).toEqual(["zed/app"]);
    expect(filter.excludeOwners).toEqual(["acme"]);
    expect(filter.reasons).toEqual(["not-planned"]);
    expect(filter.milestones).toEqual(["v2 beta"]);
    expect(filter.noMilestone).toBe(true);
    expect(filter.sort).toBe("leastUpdated");
    expect(filter.ranges).toEqual([
      { field: "updated", op: "lt", value: 7 },
      { field: "created", op: "gt", value: 14 },
      { field: "closed", op: "lt", value: 30 },
      { field: "comments", op: "gt", value: 5 },
      { field: "reactions", op: "gt", value: 2 },
    ]);
    expect(parseRange("updated", "<1y")).toEqual({ field: "updated", op: "lt", value: 365 });
    expect(parseRange("updated", "soon")).toBeNull();
    expect(buildFilter({ lens: "all" }, "sort:closed").sort).toBe("closed");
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
