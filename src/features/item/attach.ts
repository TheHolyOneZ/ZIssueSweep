export const MAX_BYTES = 10 * 1024 * 1024;

const TYPES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  svg: "image/svg+xml",
  mp4: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
};

export const ACCEPT = Object.keys(TYPES)
  .map((e) => `.${e}`)
  .join(",");

export interface AttachTarget {
  host: string;
  fullName: string;
  write: boolean;
  asAccount?: number | null;
}

export type Refusal =
  | { why: "access"; repo: string }
  | { why: "server" }
  | { why: "type"; name: string }
  | { why: "size"; name: string };

interface FileLike {
  name: string;
  type: string;
  size: number;
}

const extOf = (name: string) => /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? "";

export function fileName(file: FileLike): string {
  if (TYPES[extOf(file.name)]) return file.name;
  const ext = Object.keys(TYPES).find((e) => TYPES[e] === file.type);
  return ext ? `${file.name || "image"}.${ext}` : file.name;
}

export const isVideo = (name: string) => (TYPES[extOf(name)] ?? "").startsWith("video/");

export function refuse(file: FileLike, target: AttachTarget): Refusal | null {
  const name = fileName(file);
  if (!TYPES[extOf(name)]) return { why: "type", name };
  if (target.host !== "github.com" && !target.host.endsWith(".ghe.com")) return { why: "server" };
  if (!target.write) return { why: "access", repo: target.fullName };
  if (file.size > MAX_BYTES) return { why: "size", name };
  return null;
}

export function refusalText(r: Refusal): string {
  switch (r.why) {
    case "access":
      return `GitHub only takes images from apps where you have write access, and you don't have it in ${r.repo}.`;
    case "server":
      return "GitHub Enterprise Server doesn't take images from apps yet.";
    case "type":
      return `${r.name} isn't an image or a video, and GitHub takes nothing else from apps.`;
    case "size":
      return `${r.name} is over the 10 MB GitHub takes from apps.`;
  }
}

let serial = 0;

export function uploadToken(name: string): string {
  serial += 1;
  return `![Uploading ${name.replace(/[[\]()\n]/g, " ")}…](#upload-${Date.now().toString(36)}-${serial})`;
}

const TOKEN = /!\[Uploading [^\]\n]*…\]\(#upload-[a-z0-9]+-\d+\)/g;

export const pendingTokens = (text: string): string[] => text.match(TOKEN) ?? [];

export function assetMarkdown(name: string, url: string): string {
  if (isVideo(name)) return url;
  const alt = name
    .replace(/\.[a-z0-9]+$/i, "")
    .replace(/[\\[\]]/g, (c) => `\\${c}`)
    .replace(/\s+/g, " ");
  return `![${alt}](${url})`;
}

export function insertBlocks(
  text: string,
  caret: number,
  blocks: { token: string; alone: boolean }[],
): { text: string; caret: number } {
  let head = text.slice(0, caret);
  const tail = text.slice(caret);
  for (const b of blocks) {
    const gap = b.alone ? "\n\n" : "\n";
    if (head && !head.endsWith(gap)) head = head.endsWith("\n") ? `${head}\n` : head + gap;
    head += `${b.token}${gap}`;
  }
  return { text: head + tail.replace(/^\n+/, ""), caret: head.length };
}

export function settle(text: string, token: string, markdown: string): string {
  const at = text.indexOf(token);
  if (at < 0) return text;
  const end = at + token.length;
  if (markdown) return text.slice(0, at) + markdown + text.slice(end);
  return text.slice(0, at) + text.slice(end).replace(/^\n+/, "");
}

export function readBase64(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("That file couldn't be read"));
    reader.onload = () => {
      const out = String(reader.result);
      resolve(out.slice(out.indexOf(",") + 1));
    };
    reader.readAsDataURL(file);
  });
}
