import { useMemo, useState } from "react";
import { allActions, primaryKey } from "@/actions/registry";
import { canRun, currentCtx, run } from "@/actions/run";
import { repoLabel } from "@/app/look";
import { go } from "@/app/nav";
import { useUi } from "@/app/stores";
import { useItemList, useRepos, useViews } from "@/data/hooks";
import type { IconName } from "@/icons/Icon";
import { Combo, type ComboItem } from "@/ui/Combo";
import { Dialog } from "@/ui/Dialog";
import { StateIcon } from "@/ui/State";

function grouped<T extends { group?: string }>(list: T[]): T[] {
  const order: string[] = [];
  const by = new Map<string, T[]>();
  for (const it of list) {
    const g = it.group ?? "";
    if (!by.has(g)) {
      by.set(g, []);
      order.push(g);
    }
    by.get(g)!.push(it);
  }
  return order.flatMap((g) => by.get(g)!);
}

function PaletteBody() {
  const close = useUi((s) => s.close);
  const [q, setQ] = useState("");
  const ctx = useMemo(currentCtx, []);
  const { data: repos } = useRepos();
  const { data: views } = useViews();
  const search = q.trim().length >= 2 && !q.startsWith(">");
  const found = useItemList({ scope: "all", lens: "all", q: search ? q.trim() : "#0 is:all" });
  const actions: ComboItem[] = grouped(
    allActions()
      .filter((a) => !a.hidden && canRun(a.id, ctx))
      .map((a) => ({
        id: `a:${a.id}`,
        label: a.title,
        icon: a.icon,
        keys: primaryKey(a.id),
        group: a.group,
        keywords: `${a.keywords ?? ""} ${a.id}`,
      })),
  );
  const items: ComboItem[] = [
    ...(search
      ? found.items.slice(0, 8).map((i) => ({
          id: `i:${i.id}`,
          label: i.title,
          hint: `${i.repoFullName.split("/")[1]} #${i.number}`,
          group: "Issues and pull requests",
          lead: <StateIcon item={i} size={15} />,
          keywords: `${i.repoFullName} ${i.number}`,
        }))
      : []),
    ...actions,
    ...(views ?? []).map((v) => ({
      id: `v:${v.id}`,
      label: v.name,
      icon: (v.icon as IconName) || "views",
      group: "Saved views",
      hint: v.query,
    })),
    ...(repos ?? [])
      .filter((r) => !r.excluded)
      .map((r) => ({
        id: `r:${r.fullName}`,
        label: repoLabel(r.fullName),
        icon: "repos" as const,
        group: "Repositories",
        hint: r.unread ? `${r.unread} unread` : undefined,
      })),
  ];
  return (
    <Combo
      placeholder="Search issues, run a command, jump to a repo"
      query={q}
      onQuery={setQ}
      filter={!q.startsWith(">")}
      items={
        q.startsWith(">")
          ? actions.filter((a) => a.label.toLowerCase().includes(q.slice(1).trim().toLowerCase()))
          : items
      }
      className="max-h-[min(560px,70vh)]"
      empty={search && found.isFetching ? "Searching" : "Nothing matches. Type > to see commands only."}
      footer={<span>Type a few words to search titles and comments, or &gt; for commands.</span>}
      onSelect={(it) => {
        close();
        const [kind, ...rest] = it.id.split(":");
        const value = rest.join(":");
        if (kind === "a") requestAnimationFrame(() => run(value));
        if (kind === "i") go({ section: "inbox", lens: "all", q: "", view: null, item: Number(value) });
        if (kind === "v") {
          const v = views?.find((x) => x.id === value);
          if (v)
            go({
              section: "inbox",
              lens: "all",
              q: v.query,
              view: `view:${v.id}`,
              scope: v.scope,
              item: null,
            });
        }
        if (kind === "r") go({ section: "inbox", lens: "all", q: `repo:${value}`, view: null, item: null });
      }}
    />
  );
}

export function Palette() {
  const open = useUi((s) => s.overlay === "palette");
  const close = useUi((s) => s.close);
  return (
    <Dialog open={open} onClose={close} bare width={620} align="top">
      <PaletteBody />
    </Dialog>
  );
}
