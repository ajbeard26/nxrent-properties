import { prisma } from "@/lib/prisma";
import { normalizeWorkspaceHostname } from "@/lib/owner-email-verification";

const CACHE_MS = 60_000;
const cache = new Map<string, { value: string | null; exp: number }>();
export function invalidateWorkspaceDomainCache() { cache.clear(); }

function rootHostname(host: string): string {
  const n = normalizeWorkspaceHostname(host);
  if (!n) return "";
  return n.startsWith("www.") ? n.slice(4) : n;
}

/** Public site base URL (no trailing slash). */
export function getConfiguredAppBaseUrl(): string {
  const raw = (process.env.NEXT_PUBLIC_APP_URL || "").trim();
  if (!raw) return "https://nxrent.com";
  const withProto = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`;
  try {
    const u = new URL(withProto);
    return `${u.protocol}//${u.host}`.replace(/\/$/, "");
  } catch {
    return "https://nxrent.com";
  }
}

/** Properties product host (`p.nxrent.com`) — same deploy, not a salon custom domain. */
export function getPropertiesPortalHostname(): string {
  const fromHost = process.env.NEXT_PUBLIC_PROPERTIES_PORTAL_HOST?.trim();
  if (fromHost) return rootHostname(fromHost) || fromHost.toLowerCase();
  try {
    return rootHostname(
      new URL(process.env.NEXT_PUBLIC_PROPERTIES_PORTAL_URL || "https://p.nxrent.com").hostname,
    );
  } catch {
    return "p.nxrent.com";
  }
}

export function isPropertiesPortalHostname(host: string): boolean {
  const r = rootHostname(host) || normalizeWorkspaceHostname(host);
  if (!r) return false;
  if (r === getPropertiesPortalHostname()) return true;
  if (process.env.NODE_ENV !== "production") {
    if (r === "p.localhost" || r.startsWith("p.")) return true;
  }
  return false;
}

/**
 * Hosts that are not subject to WorkspaceDomainMapping (primary app + local + Vercel).
 */
export function isCanonicalAppHost(host: string): boolean {
  const r = rootHostname(host);
  if (!r) return true;
  if (r === "localhost" || r.startsWith("127.")) return true;
  if (r.endsWith(".vercel.app")) return true;
  if (isPropertiesPortalHostname(r)) return true;

  const vercel = process.env.VERCEL_URL?.trim();
  if (vercel && rootHostname(vercel) === r) return true;

  try {
    const app = new URL(getConfiguredAppBaseUrl());
    const appRoot = rootHostname(app.hostname);
    if (appRoot && r === appRoot) return true;
  } catch {
    /* ignore */
  }

  return false;
}

function requestHostname(req: Request): string {
  // Prefer Host (proxy-set). Do not trust client X-Forwarded-Host for tenancy / custom-domain gates.
  const h = req.headers.get("host") || "";
  return normalizeWorkspaceHostname(h);
}

function hostnameLookupVariants(host: string): string[] {
  const n = normalizeWorkspaceHostname(host);
  if (!n) return [];
  const out = [n];
  if (n.startsWith("www.")) out.push(n.slice(4));
  else out.push(`www.${n}`);
  return [...new Set(out)];
}

/** Active mapping → salon owner id, or null if none. Uses short-lived cache. */
export async function findMappedSalonOwnerIdByHostname(host: string): Promise<string | null> {
  const key = rootHostname(host) || normalizeWorkspaceHostname(host);
  if (!key) return null;

  const now = Date.now();
  const hit = cache.get(key);
  if (hit && hit.exp > now) return hit.value;

  let value: string | null = null;
  for (const h of hostnameLookupVariants(host)) {
    const row = await prisma.workspaceDomainMapping.findFirst({
      where: { hostname: h, active: true },
      select: { salonOwnerId: true },
    });
    if (row) {
      value = row.salonOwnerId;
      break;
    }
  }

  cache.set(key, { value, exp: now + CACHE_MS });
  return value;
}

export async function resolveMappedSalonOwnerIdFromRequest(req: Request): Promise<string | null> {
  const host = requestHostname(req);
  if (!host || isCanonicalAppHost(host)) return null;
  return findMappedSalonOwnerIdByHostname(host);
}
