import { useEffect, useState } from "react";

let worker: Worker | null = null;
let seq = 0;
const waiting = new Map<number, (html: string[] | null) => void>();
const cache = new Map<string, string[] | null>();

function getWorker(): Worker | null {
  if (worker) return worker;
  try {
    worker = new Worker(new URL("../../workers/shiki.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (e: MessageEvent<{ id: number; html: string[] | null }>) => {
      waiting.get(e.data.id)?.(e.data.html);
      waiting.delete(e.data.id);
    };
  } catch {
    worker = null;
  }
  return worker;
}

export function highlight(path: string, lines: string[]): Promise<string[] | null> {
  const key = `${path}\u0000${lines.length}\u0000${lines.join("\n").length}\u0000${lines[0] ?? ""}`;
  if (cache.has(key)) return Promise.resolve(cache.get(key) ?? null);
  const w = getWorker();
  if (!w) return Promise.resolve(null);
  const id = ++seq;
  return new Promise((resolve) => {
    waiting.set(id, (html) => {
      cache.set(key, html);
      resolve(html);
    });
    w.postMessage({ id, path, lines });
  });
}

export function useHighlighted(path: string | null, lines: string[]): string[] | null {
  const [html, setHtml] = useState<string[] | null>(null);
  const joined = lines.join("\n");
  useEffect(() => {
    if (!path) return;
    let live = true;
    void highlight(path, joined.split("\n")).then((h) => {
      if (live) setHtml(h);
    });
    return () => {
      live = false;
    };
  }, [path, joined]);
  return html;
}
