import { describe, expect, it } from "vitest";
import type { Repo } from "@/bindings";
import { flatOrder, groupRepos, moveOwner, moveRepo, repoKey } from "./repoOrder";

const repo = (fullName: string, over: Partial<Repo> = {}): Repo => {
  const [owner = "", name = ""] = fullName.split("/");
  return {
    id: fullName.length,
    host: "github.com",
    owner,
    name,
    fullName,
    description: null,
    url: "",
    isPrivate: false,
    isArchived: false,
    isFork: false,
    hasIssues: true,
    pushedAt: null,
    access: [],
    affiliation: "contributor",
    permission: "read",
    pinned: false,
    muted: false,
    excluded: false,
    manual: false,
    present: true,
    hue: null,
    scope: "auto",
    onlyMine: true,
    openIssues: 0,
    openPrs: 0,
    closed: 0,
    unread: 0,
    activeAt: null,
    lastSyncedAt: null,
    history: "done",
    error: null,
    ...over,
  };
};

const repos = [
  repo("bramble-sh/bramble", { activeAt: 100 }),
  repo("Verisonder/SonderWeb", { unread: 1, activeAt: 50 }),
  repo("FaFre/WebLibre", { activeAt: 300 }),
  repo("flectar/mail", { activeAt: 200 }),
  repo("flectar/core", { activeAt: 10, pinned: true }),
  repo("oom333/zen-tab-groups", { excluded: true, activeAt: 999 }),
];

const shape = (groups: ReturnType<typeof groupRepos>) =>
  groups.map((g) => [g.owner, g.list.map((r) => r.name)]);

describe("sidebar repository order", () => {
  it("puts owners with unread first, then goes by name, ignoring case", () => {
    expect(shape(groupRepos(repos, "unread"))).toEqual([
      ["Verisonder", ["SonderWeb"]],
      ["bramble-sh", ["bramble"]],
      ["FaFre", ["WebLibre"]],
      ["flectar", ["core", "mail"]],
    ]);
  });

  it("puts the most recently active owners and repositories first", () => {
    expect(shape(groupRepos(repos, "active"))).toEqual([
      ["FaFre", ["WebLibre"]],
      ["flectar", ["core", "mail"]],
      ["bramble-sh", ["bramble"]],
      ["Verisonder", ["SonderWeb"]],
    ]);
    const unpinned = repos.map((r) => ({ ...r, pinned: false }));
    expect(shape(groupRepos(unpinned, "active"))[1]).toEqual(["flectar", ["mail", "core"]]);
  });

  it("sorts A to Z with pinned repositories on top", () => {
    expect(shape(groupRepos(repos, "name")).map(([o]) => o)).toEqual([
      "bramble-sh",
      "FaFre",
      "flectar",
      "Verisonder",
    ]);
  });

  it("keeps your own order and puts what it doesn't know at the end", () => {
    const order = ["o:flectar", "r:github.com/flectar/mail", "r:github.com/flectar/core", "o:verisonder"];
    expect(shape(groupRepos(repos, "custom", order))).toEqual([
      ["flectar", ["mail", "core"]],
      ["Verisonder", ["SonderWeb"]],
      ["bramble-sh", ["bramble"]],
      ["FaFre", ["WebLibre"]],
    ]);
  });

  it("moves owners and repositories and remembers hidden ones", () => {
    const groups = groupRepos(repos, "unread");
    const prev = ["r:github.com/oom333/zen-tab-groups"];
    const owners = moveOwner(groups, "o:flectar", 0, prev);
    expect(shape(groupRepos(repos, "custom", owners)).map(([o]) => o)).toEqual([
      "flectar",
      "Verisonder",
      "bramble-sh",
      "FaFre",
    ]);
    expect(owners).toContain("r:github.com/oom333/zen-tab-groups");
    const inside = moveRepo(groups, repoKey(repos[4] as Repo), 1);
    expect(shape(groupRepos(repos, "custom", inside))[3]).toEqual(["flectar", ["mail", "core"]]);
    expect(flatOrder(groups).slice(0, 2)).toEqual(["o:verisonder", "r:github.com/verisonder/sonderweb"]);
  });
});
