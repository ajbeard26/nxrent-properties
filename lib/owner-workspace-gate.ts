import type { OwnerWorkspaceStanding } from "@/generated/prisma/client";
import { ownerBillingRecoveryApiAllowed } from "@/lib/owner-billing-access";
import { NextResponse } from "next/server";
import type { OwnerAccessContext } from "@/lib/owner-permissions";
import { getOwnerAccessContext } from "@/lib/owner-permissions";
import { ownerPrimaryNeedsEmailVerification } from "@/lib/owner-email-verification";
import { assertTenantPortalApi, workspaceHostApiGate } from "@/lib/workspace-host-gate";
import {
  isOwnerBrowserPathAllowed as isOwnerBrowserPathAllowedWithClosure,
  isOwnerClosurePendingApiPath,
} from "@/lib/owner-closure-access";

export {
  tenantPortalLockInfo,

} from "@/lib/tenant-portal-guard";
;
export { assertTenantPortalApi, workspaceHostApiGate };

function json403(code: string, standing: OwnerWorkspaceStanding, message: string) {
  return NextResponse.json({ error: message, code, standing }, { status: 403 });
}

function paymentAllowlistedApiPath(path: string): boolean {
  return (
    path === "/api/auth/refresh" ||
    path === "/api/auth/sign-out-everywhere" ||
    path === "/api/settings/close-owner-account" ||
    path.startsWith("/api/billing") ||
    path.startsWith("/api/settings") ||
    path.startsWith("/api/support-tickets") ||
    path.startsWith("/api/ai-support") ||
    path.startsWith("/api/owner/ai/") ||
    path.startsWith("/api/owner/workspace-standing") ||
    path.startsWith("/api/owner/milestone-automation") ||
    path.startsWith("/api/owner/me") ||
    path === "/api/auth/logout" ||
    path.startsWith("/api/notifications") ||
    path === "/api/session/heartbeat"
  );
}

function suspendedAllowlistedApiPath(path: string): boolean {
  return (
    path === "/api/auth/refresh" ||
    path === "/api/settings/close-owner-account" ||
    path.startsWith("/api/billing") ||
    path.startsWith("/api/settings") ||
    path.startsWith("/api/support-tickets") ||
    path.startsWith("/api/ai-support") ||
    path.startsWith("/api/owner/workspace-standing") ||
    path.startsWith("/api/owner/me") ||
    path === "/api/auth/logout" ||
    path.startsWith("/api/notifications") ||
    path === "/api/session/heartbeat"
  );
}

/** Block owner/team API calls based on salon workspace standing. */
export function ownerWorkspaceApiGate(
  req: Request,
  ctx: OwnerAccessContext,
  opts?: { closurePending?: boolean },
): NextResponse | null {
  const url = new URL(req.url);
  const path = url.pathname.replace(/\/$/, "") || "/";
  const method = req.method.toUpperCase();
  if (ctx.workspaceStandingNote?.startsWith("Permanent workspace closure") &&
    !path.startsWith("/api/auth/") && path !== "/api/owner/me" && path !== "/api/owner/workspace-standing" &&
    path !== "/api/support-tickets" && !path.startsWith("/api/support-tickets/")) {
    return json403("WORKSPACE_PERMANENTLY_CLOSED", "SUSPENDED", "This workspace is permanently closed. Sign in to create a new workspace after deletion completes.");
  }
  if (ctx.workspaceStandingNote?.startsWith("Voluntary workspace closure:") && ctx.workspaceStanding !== "ACTIVE") {
    if (!ownerBillingRecoveryApiAllowed(path, method) && path !== "/api/settings/workspace-closure" && path !== "/api/settings/workspace-export" && path !== "/api/settings/close-owner-account") return json403("WORKSPACE_CLOSED", "SUSPENDED", "This workspace is voluntarily closed. Billing, export and closure management remain available.");
  }
  // A payment recovery hold permits only recovery/account endpoints, including
  // reads. Legacy staff holds retain their existing read-only behavior.
  if (ctx.workspaceStandingNote?.startsWith("NXRENT subscription payment recovery:") && ctx.workspaceStanding !== "ACTIVE") {
    const recovery = ownerBillingRecoveryApiAllowed(path, method);
    if (!recovery) return json403("SUBSCRIPTION_PAYMENT_REQUIRED", ctx.workspaceStanding, ctx.workspaceStandingNote);
  }
  if (opts?.closurePending) {
    if (isOwnerClosurePendingApiPath(path)) return null;
    return json403(
      "WORKSPACE_CLOSURE_PENDING",
      "ACTIVE",
      "This salon workspace is scheduled for closure. Sign in on the login page to reactivate or finish closing your account.",
    );
  }
  const s = ctx.workspaceStanding;

  if (s === "ACTIVE") return null;

  if (s === "SUSPENDED") {
    if (suspendedAllowlistedApiPath(path)) return null;
    return json403(
      "WORKSPACE_SUSPENDED",
      s,
      ctx.workspaceStandingNote?.trim() ||
        "This salon workspace is suspended. Use the workspace suspended page and support there.",
    );
  }

  // PAYMENT_REQUIRED
  if (paymentAllowlistedApiPath(path)) return null;
  if (method === "GET" || method === "HEAD") return null;
  return json403(
    "PAYMENT_REQUIRED",
    ctx.workspaceStanding,
    ctx.workspaceStandingNote?.trim() ||
      "Update your NXRENT subscription billing to make changes. You can still review your workspace read-only.",
  );
}

export async function gateOwnerOrTeamWorkspace(
  req: Request,
  user: {
    id: string;
    email?: string;
    role: string;
    ownerEmailVerifiedAt?: Date | null;
    salonOwner?: {
      id: string;
      userId: string | null;
      selectedPlan: unknown;
      workspaceStanding: OwnerWorkspaceStanding;
      workspaceStandingNote: string | null;
      closureRequestedAt?: Date | null;
    } | null;
  },
): Promise<NextResponse | null> {
  const closurePending = Boolean(user.salonOwner?.closureRequestedAt);
  const ctx = await getOwnerAccessContext(user);
  if (!ctx) {
    if (user.role === "ADMIN") {
      return NextResponse.json(
        {
          error: "Marketplace staff accounts use the admin console, not the owner workspace.",
          code: "ADMIN_USE_ADMIN_CONSOLE",
        },
        { status: 403 },
      );
    }
    if (user.role === "OWNER" || user.role === "TENANT") {
      return NextResponse.json(
        {
          error:
            "Your account is not linked to a salon workspace yet. Finish setup or contact support if this persists.",
          code: "OWNER_WORKSPACE_NOT_LINKED",
        },
        { status: 403 },
      );
    }
    return null;
  }

  const hostGate = await workspaceHostApiGate(req, user);
  if (hostGate) return hostGate;

  const url = new URL(req.url);
  const path = url.pathname.replace(/\/$/, "") || "/";
  const method = req.method.toUpperCase();

  if (
    user.role === "OWNER" &&
    (await ownerPrimaryNeedsEmailVerification({
      id: user.id,
      role: user.role,
      ownerEmailVerifiedAt: user.ownerEmailVerifiedAt ?? null,
      salonOwner: user.salonOwner ? { userId: user.salonOwner.userId } : null,
    }))
  ) {
    if (!ownerEmailVerificationApiAllowlisted(path, method)) {
      return NextResponse.json(
        { error: "Verify your email to continue.", code: "OWNER_EMAIL_NOT_VERIFIED" },
        { status: 403 },
      );
    }
  }

  return ownerWorkspaceApiGate(req, ctx, { closurePending });
}

export function isOwnerBrowserPathAllowed(
  pathname: string,
  standing: OwnerWorkspaceStanding,
  opts?: { closurePending?: boolean },
): boolean {
  return isOwnerBrowserPathAllowedWithClosure(pathname, standing, opts);
}

function ownerEmailVerificationApiAllowlisted(path: string, method: string): boolean {
  const p = path.replace(/\/$/, "") || "/";
  const m = method.toUpperCase();
  if (p === "/api/auth/logout" && m === "POST") return true;
  if (p === "/api/auth/refresh" && m === "POST") return true;
  if (p === "/api/auth/verify-owner-email" && m === "POST") return true;
  if (p === "/api/auth/resend-owner-verification" && m === "POST") return true;
  if (p === "/api/owner/me" && m === "GET") return true;
  if (p === "/api/owner/workspace-standing" && m === "GET") return true;
  if (p === "/api/session/heartbeat" && m === "POST") return true;
  return false;
}
