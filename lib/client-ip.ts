/**
 * Best-effort client IP for rate limiting.
 *
 * Prefer infra-set single-value headers (Cloudflare / nginx `$remote_addr`) over
 * the leftmost `X-Forwarded-For` hop, which clients can spoof. When only XFF is
 * present, use the rightmost address (typically appended by the nearest proxy).
 */
export function clientIpFromRequest(req: Request): string {
  const cf = req.headers.get("cf-connecting-ip")?.trim();
  if (cf) return cf;

  const realIp = req.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;

  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) {
    const parts = forwarded
      .split(",")
      .map((p) => p.trim())
      .filter(Boolean);
    if (parts.length > 0) return parts[parts.length - 1]!;
  }

  return "unknown";
}
