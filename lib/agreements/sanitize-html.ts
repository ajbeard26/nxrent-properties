import DOMPurify from "isomorphic-dompurify";

const ALLOWED_TAGS = [
  "p",
  "br",
  "strong",
  "b",
  "em",
  "i",
  "u",
  "s",
  "h1",
  "h2",
  "h3",
  "h4",
  "ul",
  "ol",
  "li",
  "blockquote",
  "table",
  "thead",
  "tbody",
  "tr",
  "th",
  "td",
  "hr",
  "span",
  "div",
  "img",
];

const ALLOWED_ATTR = [
  "class",
  "colspan",
  "rowspan",
  "src",
  "alt",
  "width",
  "height",
  "data-type",
  "data-page-break",
  "data-agreement-field",
  "data-role",
  "data-field-id",
  "contenteditable",
];

/** Sanitize agreement HTML before save/send. Strips scripts and unsafe URLs. */
export function sanitizeAgreementHtml(raw: string): string {
  const input = String(raw || "");
  if (!input.trim()) return "<p></p>";
  return DOMPurify.sanitize(input, {
    ALLOWED_TAGS,
    ALLOWED_ATTR,
    ALLOW_DATA_ATTR: false,
    ADD_ATTR: ["data-agreement-field", "data-role", "data-field-id", "contenteditable"],
    FORBID_TAGS: ["script", "style", "iframe", "object", "embed", "form", "input", "button"],
    FORBID_ATTR: ["style", "onerror", "onclick", "onload", "onmouseover"],
  });
}

export function agreementContentHash(html: string): string {
  // Lightweight stable fingerprint for version comparison (not a security hash).
  let h = 0;
  const s = sanitizeAgreementHtml(html);
  for (let i = 0; i < s.length; i++) {
    h = (Math.imul(31, h) + s.charCodeAt(i)) | 0;
  }
  return `h${(h >>> 0).toString(16)}`;
}
