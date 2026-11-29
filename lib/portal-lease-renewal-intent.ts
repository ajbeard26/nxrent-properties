type PortalLeaseRenewalPostIntent = "RENEW" | "DECLINE";

/**
 * Validates POST body for `/api/portal/lease-renewal`.
 * Keep in sync with `mobile-native/src/lib/portalLeaseRenewalIntent.ts`.
 */
export function parsePortalLeaseRenewalIntentFromBody(body: unknown): PortalLeaseRenewalPostIntent | null {
  if (!body || typeof body !== "object") return null;
  const raw = (body as Record<string, unknown>).intent;
  if (typeof raw !== "string") return null;
  const intent = raw.trim().toUpperCase();
  if (intent === "RENEW" || intent === "DECLINE") return intent;
  return null;
}
