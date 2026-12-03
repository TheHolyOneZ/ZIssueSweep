import { memo, useEffect, useMemo, useRef } from "react";
import { create } from "zustand";
import { go, useNav } from "@/app/nav";
import { commands } from "@/data/ipc";
import { toast } from "@/data/toasts";
import { stripReplyMarker } from "@/lib/reply";
import { sanitizeHtml } from "@/lib/sanitize";
import { cn } from "@/ui/cx";
import { openExternal } from "./ops";

export const useLightbox = create<{ src: string | null; alt: string }>(() => ({ src: null, alt: "" }));

const ITEM_LINK = /^https?:\/\/([^/]+)\/([^/]+)\/([^/]+)\/(?:issues|pull)\/(\d+)(?:[/#?].*)?$/;

async function openLink(href: string) {
  const m = ITEM_LINK.exec(href);
  if (m) {
    const [, , owner, repo, number] = m;
    try {
      const page = await commands.itemsQuery(
        { scope: "all", lens: "all", q: `repo:${owner}/${repo} #${number} is:all` },
        0,
        1,
      );
      const hit = page.items[0];
      if (hit) {
        const section = useNav.getState().route.section;
        go({
          ...(section === "inbox" || section === "pulls" || section === "board"
            ? {}
            : { section: "inbox", lens: "all", q: "", view: null }),
          item: hit.id,
        });
        return;
      }
    } catch {}
  }
  void openExternal(href);
}

function enhance(root: HTMLElement) {
  for (const pre of root.querySelectorAll("pre")) {
    if (pre.parentElement?.dataset.codeWrap) continue;
    const wrap = document.createElement("div");
    wrap.dataset.codeWrap = "1";
    wrap.className = "group/code relative";
    pre.replaceWith(wrap);
    wrap.appendChild(pre);
    const btn = document.createElement("button");
    btn.type = "button";
    btn.dataset.copyCode = "1";
    btn.setAttribute("aria-label", "Copy code");
    btn.className =
      "absolute top-2 right-2 grid h-7 place-items-center rounded-xs bg-raised px-2 text-xs font-[550] text-text-2 opacity-0 shadow-[inset_0_0_0_1px_var(--line-2)] transition-opacity group-hover/code:opacity-100 focus-visible:opacity-100 hover:text-text-1";
    btn.textContent = "Copy";
    wrap.appendChild(btn);
  }
  for (const img of root.querySelectorAll("img")) {
    img.classList.add("cursor-zoom-in");
    if (img.dataset.watched) continue;
    img.dataset.watched = "1";
    img.addEventListener("error", () => recoverImage(img));
    if (img.complete && img.naturalWidth === 0 && img.getAttribute("src")) recoverImage(img);
  }
}

const SIGNED_ATTACHMENT = /^https:\/\/private-user-images\.githubusercontent\.com\/\d+\/\d+-([0-9a-f-]{36})/;

function recoverImage(img: HTMLImageElement) {
  const signed = SIGNED_ATTACHMENT.exec(img.src);
  if (signed && !img.dataset.retried) {
    img.dataset.retried = "1";
    img.src = `https://github.com/user-attachments/assets/${signed[1]}`;
    return;
  }
  const holder = img.closest("a") ?? img;
  const link = document.createElement("a");
  link.href = holder instanceof HTMLAnchorElement ? holder.href : img.src;
  link.className = "img-missing";
  const alt = img.alt.trim();
  link.textContent =
    alt && alt.toLowerCase() !== "image" ? `Image: ${alt}` : "Image didn't load. Open it on GitHub";
  holder.replaceWith(link);
}

export const Markdown = memo(function Markdown({ html, className }: { html: string; className?: string }) {
  const clean = useMemo(() => sanitizeHtml(html.replace(/<!--\s*zis:reply-to:[^>]*-->/g, "")), [html]);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (root.current) enhance(root.current);
  }, [clean]);
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents lint/a11y/noStaticElementInteractions: catches clicks bubbling from real links and buttons, which are keyboard reachable on their own
    <div
      ref={root}
      className={cn("prose selectable", className)}
      onClick={(e) => {
        const target = e.target as HTMLElement;
        const copy = target.closest<HTMLButtonElement>("[data-copy-code]");
        if (copy) {
          const code = copy.parentElement?.querySelector("pre")?.textContent ?? "";
          void navigator.clipboard.writeText(code).then(
            () => {
              copy.textContent = "Copied";
              setTimeout(() => {
                copy.textContent = "Copy";
              }, 1400);
            },
            () => toast.error("Couldn't copy to the clipboard"),
          );
          return;
        }
        const img = target.closest("img");
        if (img && !img.closest("a")) {
          useLightbox.setState({ src: img.currentSrc || img.src, alt: img.alt });
          return;
        }
        const a = target.closest("a");
        if (!a) return;
        const href = a.getAttribute("href");
        if (!href || href.startsWith("#")) return;
        e.preventDefault();
        if (a.querySelector("img") && !ITEM_LINK.test(href)) {
          const inner = a.querySelector("img")!;
          useLightbox.setState({ src: inner.currentSrc || inner.src, alt: inner.alt });
          return;
        }
        void openLink(href);
      }}
      dangerouslySetInnerHTML={{ __html: clean }}
    />
  );
});

export function plainBody(md: string) {
  return stripReplyMarker(md);
}
