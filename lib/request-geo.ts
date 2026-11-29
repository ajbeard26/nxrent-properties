import "server-only";

/** Best-effort client geography from common edge / host headers (no external geo API). */
export function geoFromRequest(req: Request): { country: string | null; region: string | null } {
  const rawCountry =
    req.headers.get("cf-ipcountry") ||
    req.headers.get("CF-IPCountry") ||
    req.headers.get("x-vercel-ip-country") ||
    "";
  const c = rawCountry.trim().toUpperCase();
  const country =
    c && c !== "XX" && c !== "T1" && c.length === 2 ? c.slice(0, 2) : null;

  const rawRegion =
    req.headers.get("cf-region-code") ||
    req.headers.get("CF-Region-Code") ||
    req.headers.get("x-vercel-ip-country-region") ||
    "";
  const region = rawRegion.trim().slice(0, 64) || null;

  return { country, region };
}

/** First three octets of an IPv4 address for coarse “same network” checks. */
export function ipv4Prefix24(ip: string): string | null {
  const m = /^(\d{1,3}\.\d{1,3}\.\d{1,3})\.\d{1,3}$/.exec(ip.trim());
  return m ? m[1] : null;
}
