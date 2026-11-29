import { getNxrentTrustedFormHosts } from "@/lib/site-urls";
import { findMappedSalonOwnerIdByHostname } from "@/lib/workspace-domain";

function hostFromHeaderUrl(raw: string | null): string | null {
  if (!raw) return null;
  try {
    return new URL(raw).hostname.toLowerCase();
  } catch {
    return null;
  }
}

function candidateHosts(req: Request): string[] {
  const hosts: string[] = [];
  const originHost = hostFromHeaderUrl(req.headers.get("origin"));
  if (originHost) hosts.push(originHost);
  const refererHost = hostFromHeaderUrl(req.headers.get("referer"));
  if (refererHost) hosts.push(refererHost);
  try {
    hosts.push(new URL(req.url).hostname.toLowerCase());
  } catch {
    /* ignore */
  }
  return [...new Set(hosts)];
}

/**
 * Require browser POSTs to come from a known NXRENT host or an active workspace custom domain.
 * Blocks drive-by CSRF from random sites and anonymous cross-origin abuse.
 */
export async function publicFormPostOriginAllowed(req: Request): Promise<boolean> {
  const trusted = getNxrentTrustedFormHosts();
  const hosts = candidateHosts(req);
  if (hosts.length === 0) return false;

  for (const host of hosts) {
    if (trusted.has(host)) return true;
  }

  for (const host of hosts) {
    if (await findMappedSalonOwnerIdByHostname(host)) return true;
  }

  return false;
}
