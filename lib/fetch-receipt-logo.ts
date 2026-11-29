import { isIP } from "node:net";
import { isPublicNetworkAddress, requestPublicHttps } from "@/lib/safe-outbound-https";

const MAX_BYTES = 400_000;
const ALLOWED_TYPES = new Set(["image/png", "image/jpeg", "image/jpg", "image/webp"]);

/** Block private/internal hostnames and IP ranges to prevent SSRF. */
function isPrivateHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  if (h === "localhost" || h === "127.0.0.1" || h === "::1" || h === "0.0.0.0") return true;
  if (h === "169.254.169.254" || h === "metadata.google.internal") return true;
  if (h.endsWith(".localhost") || h.endsWith(".local") || h.endsWith(".internal")) return true;
  if (isIP(h) && !isPublicNetworkAddress(h)) return true;
  return false;
}

function validateFetchUrl(urlStr: string): URL | null {
  try {
    const u = new URL(urlStr);
    if (u.protocol !== "https:") return null;
    if (u.username || u.password) return null;
    if (isPrivateHost(u.hostname)) return null;
    return u;
  } catch {
    return null;
  }
}

/**
 * Fetch a small image for PDF embedding. HTTPS only; size and MIME capped.
 * Blocks SSRF by rejecting private/internal hostnames and re-validating each redirect hop.
 */
export async function fetchReceiptLogoBuffer(urlStr: string): Promise<Buffer | null> {
  const trimmed = urlStr.trim();
  if (!trimmed) return null;

  let current = trimmed;
  try {
    for (let hop = 0; hop <= 5; hop++) {
      const u = validateFetchUrl(current);
      if (!u) return null;

      const res = await requestPublicHttps(current, {
        timeoutMs: 10_000,
        maxResponseBytes: MAX_BYTES,
        headers: { Accept: "image/png,image/jpeg,image/webp,*/*" },
      });

      if (res.status >= 300 && res.status < 400) {
        const rawLocation = res.headers.location;
        const location = Array.isArray(rawLocation) ? rawLocation[0] : rawLocation;
        if (!location) return null;
        current = new URL(location, current).href;
        continue;
      }

      if (res.status < 200 || res.status >= 300) return null;
      const rawCt = res.headers["content-type"];
      const ct = rawCt?.split(";")[0]?.trim().toLowerCase() ?? "";
      if (!ALLOWED_TYPES.has(ct)) return null;
      const buf = res.body;
      if (buf.length === 0 || buf.length > MAX_BYTES) return null;
      return buf;
    }
    return null;
  } catch {
    return null;
  }
}

export function isValidReceiptLogoUrlForStorage(urlStr: string): boolean {
  const t = urlStr.trim();
  if (!t) return true;
  if (t.length > 2000) return false;
  return validateFetchUrl(t) != null;
}
