/** Exact paths/prefix boundaries avoid lookalikes such as /api/billing-exports. */
export function ownerBillingRecoveryApiAllowed(path: string, method: string): boolean {
  const p = path.replace(/\/$/, "") || "/";
  return p === "/api/billing" || p.startsWith("/api/billing/") ||
    p === "/api/settings" && (method === "GET" || method === "HEAD") ||
    p === "/api/settings/close-owner-account" || p === "/api/owner/me" ||
    p === "/api/owner/workspace-standing" || p === "/api/session/heartbeat" ||
    p.startsWith("/api/auth/") || p === "/api/support-tickets" || p.startsWith("/api/support-tickets/");
}
