/** Plain-text helpers for support replies (email-safe; no HTML stored). */

export function wrapSelection(
  value: string,
  start: number,
  end: number,
  before: string,
  after: string = before,
) {
  const selected = value.slice(start, end) || "text";
  const next = `${value.slice(0, start)}${before}${selected}${after}${value.slice(end)}`;
  const cursorStart = start + before.length;
  const cursorEnd = cursorStart + selected.length;
  return { value: next, cursorStart, cursorEnd };
}

export function prefixSelectedLines(value: string, start: number, end: number, prefix: string) {
  const lineStart = value.lastIndexOf("\n", Math.max(0, start - 1)) + 1;
  const lineEndIdx = value.indexOf("\n", end);
  const lineEnd = lineEndIdx === -1 ? value.length : lineEndIdx;
  const block = value.slice(lineStart, lineEnd);
  const nextBlock = block
    .split("\n")
    .map((line) => (line.startsWith(prefix) ? line : `${prefix}${line || ""}`))
    .join("\n");
  const next = `${value.slice(0, lineStart)}${nextBlock}${value.slice(lineEnd)}`;
  return {
    value: next,
    cursorStart: lineStart,
    cursorEnd: lineStart + nextBlock.length,
  };
}

export function insertLink(value: string, start: number, end: number, url: string) {
  const label = value.slice(start, end).trim() || "link";
  const safeUrl = url.trim();
  if (!safeUrl) return { value, cursorStart: start, cursorEnd: end };
  const snippet = `${label} (${safeUrl})`;
  const next = `${value.slice(0, start)}${snippet}${value.slice(end)}`;
  return {
    value: next,
    cursorStart: start,
    cursorEnd: start + snippet.length,
  };
}

/** Very small display formatter for admin thread bubbles (bold/italic only). */
export function formatSupportPlainTextNodes(text: string): Array<
  | { type: "text"; value: string }
  | { type: "bold"; value: string }
  | { type: "italic"; value: string }
> {
  const nodes: Array<
    | { type: "text"; value: string }
    | { type: "bold"; value: string }
    | { type: "italic"; value: string }
  > = [];
  const pattern = /(\*\*([^*]+)\*\*|_([^_]+)_)/g;
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text))) {
    if (match.index > last) {
      nodes.push({ type: "text", value: text.slice(last, match.index) });
    }
    if (match[2]) nodes.push({ type: "bold", value: match[2] });
    else if (match[3]) nodes.push({ type: "italic", value: match[3] });
    last = match.index + match[0].length;
  }
  if (last < text.length) nodes.push({ type: "text", value: text.slice(last) });
  if (!nodes.length) nodes.push({ type: "text", value: text });
  return nodes;
}
