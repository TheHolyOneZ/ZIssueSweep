import { createCssVariablesTheme, createHighlighterCore, type HighlighterCore } from "shiki/core";
import { createJavaScriptRegexEngine } from "shiki/engine/javascript";

const theme = createCssVariablesTheme({ name: "radar", variablePrefix: "--sh-", fontStyle: true });

const LANGS: Record<string, () => Promise<unknown>> = {
  rust: () => import("shiki/dist/langs/rust.mjs"),
  typescript: () => import("shiki/dist/langs/typescript.mjs"),
  tsx: () => import("shiki/dist/langs/tsx.mjs"),
  javascript: () => import("shiki/dist/langs/javascript.mjs"),
  python: () => import("shiki/dist/langs/python.mjs"),
  go: () => import("shiki/dist/langs/go.mjs"),
  json: () => import("shiki/dist/langs/json.mjs"),
  toml: () => import("shiki/dist/langs/toml.mjs"),
  yaml: () => import("shiki/dist/langs/yaml.mjs"),
  markdown: () => import("shiki/dist/langs/markdown.mjs"),
  css: () => import("shiki/dist/langs/css.mjs"),
  html: () => import("shiki/dist/langs/html.mjs"),
  bash: () => import("shiki/dist/langs/bash.mjs"),
  java: () => import("shiki/dist/langs/java.mjs"),
  c: () => import("shiki/dist/langs/c.mjs"),
  cpp: () => import("shiki/dist/langs/cpp.mjs"),
  csharp: () => import("shiki/dist/langs/csharp.mjs"),
  ruby: () => import("shiki/dist/langs/ruby.mjs"),
  php: () => import("shiki/dist/langs/php.mjs"),
  kotlin: () => import("shiki/dist/langs/kotlin.mjs"),
  swift: () => import("shiki/dist/langs/swift.mjs"),
  sql: () => import("shiki/dist/langs/sql.mjs"),
  dockerfile: () => import("shiki/dist/langs/dockerfile.mjs"),
};

const EXT: Record<string, string> = {
  rs: "rust",
  ts: "typescript",
  mts: "typescript",
  cts: "typescript",
  tsx: "tsx",
  js: "javascript",
  jsx: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  py: "python",
  go: "go",
  json: "json",
  toml: "toml",
  yml: "yaml",
  yaml: "yaml",
  md: "markdown",
  css: "css",
  html: "html",
  sh: "bash",
  bash: "bash",
  zsh: "bash",
  java: "java",
  c: "c",
  h: "c",
  cc: "cpp",
  cpp: "cpp",
  hpp: "cpp",
  cs: "csharp",
  rb: "ruby",
  php: "php",
  kt: "kotlin",
  swift: "swift",
  sql: "sql",
};

function langOf(path: string): string | null {
  const name = path.split("/").pop() ?? "";
  if (name === "Dockerfile") return "dockerfile";
  if (name === "Cargo.lock") return "toml";
  const ext = name.includes(".") ? name.split(".").pop()!.toLowerCase() : "";
  return EXT[ext] ?? null;
}

const esc = (s: string) => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

let highlighter: Promise<HighlighterCore> | null = null;
const loaded = new Set<string>();

self.onmessage = async (e: MessageEvent<{ id: number; path: string; lines: string[] }>) => {
  const { id, path, lines } = e.data;
  const lang = langOf(path);
  if (!lang || !LANGS[lang]) {
    self.postMessage({ id, html: null });
    return;
  }
  try {
    highlighter ??= createHighlighterCore({
      themes: [theme],
      langs: [],
      engine: createJavaScriptRegexEngine(),
    });
    const h = await highlighter;
    if (!loaded.has(lang)) {
      await h.loadLanguage(LANGS[lang]!() as never);
      loaded.add(lang);
    }
    const tokens = h.codeToTokensBase(lines.join("\n"), { lang, theme: "radar" });
    const html = tokens.map((line) =>
      line
        .map((t) => {
          const style = `${t.color ? `color:${t.color};` : ""}${t.fontStyle === 1 ? "font-style:italic;" : ""}`;
          return style ? `<span style="${style}">${esc(t.content)}</span>` : esc(t.content);
        })
        .join(""),
    );
    self.postMessage({ id, html });
  } catch {
    self.postMessage({ id, html: null });
  }
};
