// Caption parsing shared by the server (to index hashtags and notify
// mentioned users) and the web app (to render them as links), so both sides
// always agree on what counts as a tag or a mention.

export type CaptionToken =
  | { type: "text"; value: string }
  | { type: "hashtag"; value: string; tag: string }
  | { type: "mention"; value: string; username: string };

// A tag/mention must start at the beginning or after a non-word character,
// so "email@example.com" is not a mention.
const TOKEN_RE = /(^|[^\p{L}\p{N}_])([#@])([\p{L}\p{N}_][\p{L}\p{N}_.]*)/gu;

const trimDots = (s: string) => s.replace(/\.+$/, "");

export function tokenizeCaption(caption: string): CaptionToken[] {
  const out: CaptionToken[] = [];
  let last = 0;
  for (const m of caption.matchAll(TOKEN_RE)) {
    const [, lead = "", sigil, rawName = ""] = m;
    const name = trimDots(rawName);
    if (!name) continue;
    const start = m.index + lead.length;
    if (start > last) out.push({ type: "text", value: caption.slice(last, start) });
    const value = sigil + name;
    if (sigil === "#") out.push({ type: "hashtag", value, tag: name.toLowerCase() });
    else out.push({ type: "mention", value, username: name.toLowerCase() });
    last = start + value.length;
  }
  if (last < caption.length) out.push({ type: "text", value: caption.slice(last) });
  return out;
}

export function extractHashtags(caption: string): string[] {
  const tags = tokenizeCaption(caption)
    .filter((t) => t.type === "hashtag")
    .map((t) => t.tag)
    .filter((t) => t.length <= 64);
  return [...new Set(tags)];
}

export function extractMentions(caption: string): string[] {
  const names = tokenizeCaption(caption)
    .filter((t) => t.type === "mention")
    .map((t) => t.username);
  return [...new Set(names)];
}
