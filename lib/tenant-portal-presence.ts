/** Renter counts as "online" in owner UI if portal was touched within this window. */
const TENANT_PORTAL_ONLINE_WINDOW_MS = 5 * 60 * 1000;

/** Minimum gap between DB writes when the portal loads (see touch helper). */
export const TENANT_PORTAL_LAST_SEEN_TOUCH_MS = 60 * 1000;

export function tenantPortalIsOnline(
  portalLastSeenAtIso: string | null | undefined,
  nowMs: number = Date.now(),
): boolean {
  if (!portalLastSeenAtIso) return false;
  const t = new Date(portalLastSeenAtIso).getTime();
  if (Number.isNaN(t)) return false;
  return nowMs - t < TENANT_PORTAL_ONLINE_WINDOW_MS;
}

export function formatTenantPortalLastSeenRelative(
  portalLastSeenAtIso: string | null | undefined,
  nowMs: number = Date.now(),
): string {
  if (!portalLastSeenAtIso) return "Never";
  const t = new Date(portalLastSeenAtIso).getTime();
  if (Number.isNaN(t)) return "—";
  const diffMs = nowMs - t;
  if (diffMs < 45_000) return "Just now";
  const sec = Math.floor(diffMs / 1000);
  if (sec < 3600) return `${Math.floor(sec / 60)}m ago`;
  const min = Math.floor(sec / 60);
  if (min < 1440) return `${Math.floor(min / 60)}h ago`;
  const d = Math.floor(min / 1440);
  if (d < 7) return `${d}d ago`;
  return new Date(portalLastSeenAtIso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}
