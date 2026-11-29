import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getOwnerAccessContext } from "@/lib/owner-permissions";
import { isOwnerBrowserPathAllowed } from "@/lib/owner-workspace-gate";
import { ownerPrimaryNeedsEmailVerification } from "@/lib/owner-email-verification";
import { getSessionUserForWorkspaceGate } from "@/lib/session";
import {
  canReactivateClosure,
  reactivationDeadline,
} from "@/lib/owner-account-closure";

/**
 * Owner/team: current workspace standing and whether the browser path is allowed
 * (SUSPENDED redirects most UI to /workspace-suspended).
 */
export async function GET(req: Request) {
  const user = await getSessionUserForWorkspaceGate();
  if (!user) {
    return NextResponse.json({ error: "Not logged in" }, { status: 401 });
  }

  const url = new URL(req.url);
  const pathRaw = url.searchParams.get("path") || "/dashboard";
  const p = pathRaw.split("?")[0].replace(/\/$/, "") || "/";

  const closureAt = user.salonOwner?.closureRequestedAt ?? null;
  if (closureAt) {
    const voluntary = await prisma.workspaceClosureRecord.findUnique({ where: { activeOwnerId: user.salonOwner!.id }, select: { status: true } });
    if (voluntary) {
      const allowed = p === "/settings" || p.startsWith("/settings/") || p === "/support" || p.startsWith("/support/");
      return NextResponse.json({ standing: "WORKSPACE_CLOSED", note: "This workspace was voluntarily closed. Data is retained. A new paid subscription is required to reopen.", closurePending: true, canReactivate: voluntary.status === "closed", allowed, redirectTo: allowed ? null : "/settings?tab=account&section=close" });
    }
    const permanent = await prisma.workspaceClosureJob.findUnique({ where: { ownerId: user.salonOwner!.id }, select: { status: true } });
    if (permanent) return NextResponse.json({ standing: "PERMANENT_CLOSURE", note: "Permanent closure is queued or complete. Deleted content cannot be restored.", closurePending: true, canReactivate: false,
      deletionStatus: permanent.status, allowed: p === "/returning-customer", redirectTo: p === "/returning-customer" ? null : "/returning-customer" });
    const allowed = isOwnerBrowserPathAllowed(pathRaw, "ACTIVE", { closurePending: true });
    return NextResponse.json({
      standing: "CLOSURE_PENDING",
      note: null,
      allowed,
      closurePending: true,
      canReactivate: canReactivateClosure(closureAt),
      reactivateBefore: reactivationDeadline(closureAt).toISOString(),
      redirectTo: allowed ? null : "/login",
    });
  }

  if (!user.isActive) {
    return NextResponse.json({
      standing: "CLOSURE_PENDING",
      note: null,
      allowed: false,
      closurePending: true,
      redirectTo: "/login",
    });
  }

  if (
    await ownerPrimaryNeedsEmailVerification({
      id: user.id,
      role: user.role,
      ownerEmailVerifiedAt: user.ownerEmailVerifiedAt,
      salonOwner: user.salonOwner ? { userId: user.salonOwner.userId } : null,
    })
  ) {
    const onVerify = p === "/verify-email" || p.startsWith("/verify-email/");
    return NextResponse.json({
      standing: user.salonOwner?.workspaceStanding ?? "ACTIVE",
      note: user.salonOwner?.workspaceStandingNote ?? null,
      allowed: onVerify,
      redirectTo: onVerify ? null : "/verify-email",
      needsEmailVerification: true,
    });
  }

  const ctx = await getOwnerAccessContext(user);
  if (!ctx) {
    return NextResponse.json({
      standing: "ACTIVE",
      note: null,
      allowed: true,
      redirectTo: null,
    });
  }

  const path = pathRaw;
  const subscription = await prisma.ownerBillingSubscription.findUnique({ where: { currentOwnerId: ctx.ownerId }, select: { status: true } });
  if (subscription?.status === "canceled" && ctx.workspaceStandingNote?.startsWith("NXRENT subscription payment recovery:")) {
    const recoveryPage = p === "/settings" || p.startsWith("/settings/") || p === "/support" || p.startsWith("/support/");
    return NextResponse.json({ standing: ctx.workspaceStanding, note: ctx.workspaceStandingNote, subscriptionStatus: "canceled", allowed: recoveryPage, redirectTo: recoveryPage ? null : "/settings?tab=billing" });
  }
  const allowed = isOwnerBrowserPathAllowed(path, ctx.workspaceStanding);

  return NextResponse.json({
    standing: ctx.workspaceStanding,
    note: ctx.workspaceStandingNote,
    allowed,
    redirectTo: allowed
      ? null
      : ctx.workspaceStanding === "PAYMENT_REQUIRED"
        ? "/account-status"
        : "/workspace-suspended",
  });
}
