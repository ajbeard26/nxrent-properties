import type { OwnerWorkspaceStanding } from "@/generated/prisma/client";

/** Browser paths reachable while closure is scheduled (owner is signed out / inactive). */
function isOwnerClosurePendingBrowserPath(pathname: string): boolean {
  const p = pathname.split("?")[0].replace(/\/$/, "") || "/";
  return (
    p === "/login" ||
    p === "/returning-customer" ||
    p.startsWith("/login/") ||
    p === "/settings" ||
    p.startsWith("/settings/") ||
    p === "/account-status" ||
    p.startsWith("/account-status/") ||
    p === "/workspace-suspended" ||
    p.startsWith("/workspace-suspended/") ||
    p === "/support" ||
    p.startsWith("/support/") ||
    p === "/notifications" ||
    p.startsWith("/notifications/")
  );
}

export function isOwnerClosurePendingApiPath(pathname: string): boolean {
  const p = pathname.replace(/\/$/, "") || "/";
  return (
    p === "/api/auth/logout" ||
    p === "/api/auth/refresh" ||
    p === "/api/auth/reactivate-owner" ||
    p === "/api/settings/close-owner-account" ||
    p.startsWith("/api/settings") ||
    p.startsWith("/api/billing") ||
    p.startsWith("/api/support-tickets") ||
    p === "/api/owner/workspace-standing" ||
    p === "/api/owner/me" ||
    p === "/api/session/heartbeat"
  );
}

export function isOwnerBrowserPathAllowed(
  pathname: string,
  standing: OwnerWorkspaceStanding,
  opts?: { closurePending?: boolean },
): boolean {
  if (opts?.closurePending) {
    return isOwnerClosurePendingBrowserPath(pathname);
  }

  const p = pathname.split("?")[0].replace(/\/$/, "") || "/";
  if (p === "/verify-email" || p.startsWith("/verify-email/")) return true;
  if (standing === "ACTIVE") return true;
  if (standing === "SUSPENDED" && (p === "/settings" || p === "/account-status" || p === "/support")) return true;
  if (standing === "PAYMENT_REQUIRED") {
    return paymentRequiredAllowlistedBrowserPath(pathname);
  }
  if (p === "/workspace-suspended" || p.startsWith("/workspace-suspended/")) return true;
  return false;
}

function paymentRequiredAllowlistedBrowserPath(pathname: string): boolean {
  const p = pathname.split("?")[0].replace(/\/$/, "") || "/";
  return (
    p === "/" ||
    p === "/account-status" ||
    p.startsWith("/account-status/") ||
    p === "/dashboard" ||
    p.startsWith("/dashboard/") ||
    p === "/join-waitlist" ||
    p.startsWith("/join-waitlist/") ||
    p === "/support" ||
    p.startsWith("/support/") ||
    p === "/settings" ||
    p.startsWith("/settings/") ||
    p === "/notifications" ||
    p.startsWith("/notifications/")
  );
}
