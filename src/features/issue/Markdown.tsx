import { type MouseEvent, useEffect, useMemo, useRef } from "react";
import { api, openExternal } from "@/lib/api";
import { buildFilter } from "@/lib/filter-lang";
import { sanitizeHtml } from "@/lib/sanitize";
import { toast, useUi } from "@/stores/ui";
import s from "./Markdown.module.css";

const ISSUE_URL = /^https:\/\/github\.com\/([^/]+\/[^/]+)\/issues\/(\d+)(?:[#?].*)?$/;

export async function openIssueLink(href: string) {
  const match = ISSUE_URL.exec(href);
  if (match) {
    const [, repo, number] = match;
    const page = await api
      .listIssues(buildFilter({ lens: "all" }, `repo:${repo} #${number}`), 1, 0)
      .catch(() => null);
    const hit = page?.items.find(
      (i) => String(i.number) === number && i.repoFullName.toLowerCase() === repo?.toLowerCase(),
    );
    if (hit) {
      useUi.setState({ selectedId: hit.id, section: "inbox" });
      return;
    }
  }
  await openExternal(href);
}

export function Markdown({
  html,
  emptyText = "No description provided.",
}: {
  html: string;
  emptyText?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const clean = useMemo(() => sanitizeHtml(html), [html]);
  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    for (const pre of root.querySelectorAll("pre")) {
      const host =
        pre.parentElement?.classList.contains("highlight") ||
        pre.parentElement?.classList.contains("snippet-clipboard-content")
          ? pre.parentElement
          : pre;
      if (host.querySelector(":scope > .zis-copy")) continue;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "zis-copy";
      btn.textContent = "Copy";
      btn.dataset.copy = "1";
      host.appendChild(btn);
    }
  }, [clean]);
  const onClick = (e: MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    if (target.dataset.copy) {
      e.preventDefault();
      const code = target.parentElement?.querySelector("pre")?.textContent ?? "";
      navigator.clipboard.writeText(code).then(() => {
        target.textContent = "Copied";
        setTimeout(() => {
          target.textContent = "Copy";
        }, 1200);
      });
      return;
    }
    const anchor = target.closest("a");
    if (anchor?.href) {
      e.preventDefault();
      const href = anchor.getAttribute("href") ?? "";
      if (href.startsWith("#")) return;
      openIssueLink(anchor.href).catch(() =>
        toast({ tone: "danger", title: "Could not open link" }),
      );
    }
  };
  if (!clean.trim()) return <p className={`${s.md} ${s.empty}`}>{emptyText}</p>;
  return (
    <div ref={ref} className={s.md} onClick={onClick} dangerouslySetInnerHTML={{ __html: clean }} />
  );
}
