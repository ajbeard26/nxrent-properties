/**
 * Normalize user-supplied URLs to HTTPS only. Rejects javascript:, data:, file:, and plain HTTP.
 */
export function normalizeHttpsUrl(raw: unknown, maxLen: number): string | null {
  const value = typeof raw === "string" ? raw.trim() : String(raw ?? "").trim();
  if (!value) return null;
  try {
    const withProtocol = /^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : `https://${value}`;
    const url = new URL(withProtocol);
    if (!url.hostname) return null;
    if (url.protocol !== "https:") return null;
    if (url.username || url.password) return null;
    const normalized = url.toString();
    return normalized.length <= maxLen ? normalized : null;
  } catch {
    return null;
  }
}

/** True when the string parses as http(s) — safe for <a href>. */
export function isSafeHttpUrlForHref(raw: string | null | undefined): boolean {
  return normalizeHttpsUrl(raw, 4096) !== null;
}
