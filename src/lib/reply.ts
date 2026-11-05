export const REPLY_MARKER = (commentId: string) => `<!-- zis:reply-to:${commentId} -->`;

export function stripReplyMarker(body: string): string {
  return body.replace(/\n*<!-- zis:reply-to:[^>]*-->\s*$/m, "").trimEnd();
}

export function quoteLines(text: string): string {
  return text
    .replace(/\r\n/g, "\n")
    .trim()
    .split("\n")
    .map((line) => (line.length ? `> ${line}` : ">"))
    .join("\n");
}

export interface ReplyTarget {
  commentId: string | null;
  author: string | null;
  quote: string;
}

export function buildReplyPrefix(target: ReplyTarget, maxQuote = 600): string {
  const cleaned = stripReplyMarker(target.quote)
    .split("\n")
    .filter((line) => !/^\s*>/.test(line))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  const clipped = cleaned.length > maxQuote ? `${cleaned.slice(0, maxQuote).trimEnd()}…` : cleaned;
  const parts: string[] = [];
  if (clipped) parts.push(quoteLines(clipped));
  if (target.author) parts.push(`@${target.author} `);
  return parts.join("\n\n");
}

export function finalizeBody(body: string, target: ReplyTarget | null, markers: boolean): string {
  const trimmed = body.trimEnd();
  if (!target?.commentId || !markers) return trimmed;
  return `${stripReplyMarker(trimmed)}\n\n${REPLY_MARKER(target.commentId)}`;
}
