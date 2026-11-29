/**
 * Returns a same-app path for post-login redirects, or null if unsafe.
 * Blocks open redirects (//evil.com, https:, backslashes, protocol-relative,
 * URL-encoded slashes like %2F%2F, null bytes, etc.).
 */
export function safeInternalNextPath(path: string | null): string | null {
  if (!path || path.length > 512) return null;
  // Decode once to catch %2F%2F → // and similar URL-encoded tricks
  let decoded: string;
  try {
    decoded = decodeURIComponent(path);
  } catch {
    return null; // malformed percent-encoding
  }
  if (!decoded.startsWith("/") || decoded.startsWith("//")) return null;
  if (decoded.includes("://") || decoded.includes("\\")) return null;
  if (decoded.includes("\0")) return null;
  // Reject anything that looks like an absolute URL or protocol-relative
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(decoded)) return null;
  return path; // return original (not decoded) — Next.js handles its own URL parsing
}
