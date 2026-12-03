import type { InfiniteData } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import type { ItemPage, ItemSummary } from "@/bindings";
import { queryClient } from "./client";
import { qk } from "./keys";
import { findSummary, patchSummaries } from "./patch";

const item = (id: number): ItemSummary =>
  ({
    id,
    title: `Item ${id}`,
    unread: "new",
    labels: [],
    assignees: [],
    repoFullName: "a/b",
    number: id,
  }) as unknown as ItemSummary;

describe("cache patching", () => {
  it("patches and removes items across cached pages and keeps the total honest", () => {
    const key = qk.list({ scope: "all", lens: "inbox", q: "" });
    queryClient.setQueryData<InfiniteData<ItemPage, number>>(key, {
      pages: [
        { items: [item(1), item(2)], total: 4 },
        { items: [item(3), item(4)], total: 4 },
      ],
      pageParams: [0, 2],
    });
    patchSummaries(new Set([2]), (s) => ({ ...s, unread: "none" }));
    expect(findSummary(2)?.unread).toBe("none");
    patchSummaries(new Set([1, 3]), () => null);
    const data = queryClient.getQueryData<InfiniteData<ItemPage, number>>(key)!;
    expect(data.pages.flatMap((p) => p.items.map((i) => i.id))).toEqual([2, 4]);
    expect(data.pages.at(-1)?.total).toBe(2);
  });
});
