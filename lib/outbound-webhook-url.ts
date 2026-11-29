import { isIP } from "node:net";
import { normalizeHttpsUrl } from "@/lib/https-url";
import { isPublicNetworkAddress } from "@/lib/safe-outbound-https";

/** Block obvious SSRF targets for owner-configured outbound webhooks. */
export function normalizeOutboundWebhookUrl(raw: unknown): string | null {
  const url = normalizeHttpsUrl(raw, 2048);
  if (!url) return null;

  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }

  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) return null;
  if (isIP(host) && !isPublicNetworkAddress(host)) return null;

  return url;
}
