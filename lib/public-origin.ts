import { normalizeWorkspaceHostname } from "@/lib/owner-email-verification";
import { getConfiguredAppBaseUrl } from "@/lib/workspace-domain";

function hostAliases(hostname: string): string[] {
  const h = normalizeWorkspaceHostname(hostname);
  if (!h) return [];
  const root = h.startsWith("www.") ? h.slice(4) : h;
  if (!root) return [];
  return [root, `www.${root}`];
}

function addUrlHost(hosts: Set<string>, raw: string | undefined) {
  const value = (raw || "").trim();
  if (!value) return;
  const withProto = /^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : `https://${value}`;
  try {
    for (const alias of hostAliases(new URL(withProto).hostname)) {
      hosts.add(alias);
    }
  } catch {
    /* ignore invalid env */
  }
}

/**
 * Hostnames allowed for payment / billing / demo redirects.
 * Built from configured public URLs — never from client Origin / X-Forwarded-Host.
 */
function getTrustedPublicHostnames(): Set<string> {
  const hosts = new Set<string>();
  addUrlHost(hosts, process.env.NEXT_PUBLIC_APP_URL);
  addUrlHost(hosts, process.env.NEXT_PUBLIC_MARKETPLACE_URL);
  addUrlHost(hosts, process.env.NEXT_PUBLIC_DEMO_URL);
  addUrlHost(hosts, process.env.NEXT_PUBLIC_GOOGLE_OAUTH_APP_ORIGIN);
  // Safe defaults when env is incomplete
  for (const alias of hostAliases("nxrent.com")) hosts.add(alias);
  for (const alias of hostAliases("demo.nxrent.com")) hosts.add(alias);

  const vercel = process.env.VERCEL_URL?.trim().split(":")[0];
  if (vercel) {
    for (const alias of hostAliases(vercel)) hosts.add(alias);
  }

  if (process.env.NODE_ENV !== "production") {
    hosts.add("localhost");
    hosts.add("127.0.0.1");
  }

  return hosts;
}

function requestHostHeader(req: Request): string {
  // Prefer Host (set by the reverse proxy). Do not trust X-Forwarded-Host here —
  // clients can spoof it when the app is reachable without a stripping proxy.
  return normalizeWorkspaceHostname(req.headers.get("host") || "");
}

/**
 * Public base URL for redirects and payment providers.
 *
 * Uses the request Host only when it matches a configured trusted hostname;
 * otherwise falls back to NEXT_PUBLIC_APP_URL. Never trusts client `Origin`
 * or `X-Forwarded-Host` for return URLs.
 */
export function getPublicOriginFromRequest(req: Request): string {
  const host = requestHostHeader(req);
  const trusted = getTrustedPublicHostnames();

  if (host && trusted.has(host)) {
    const isLocal = host.startsWith("localhost") || host.startsWith("127.");
    const proto =
      process.env.NODE_ENV === "production" && !isLocal
        ? "https"
        : req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() ||
          (isLocal ? "http" : "https");
    return `${proto}://${host}`.replace(/\/$/, "");
  }

  return getConfiguredAppBaseUrl();
}
