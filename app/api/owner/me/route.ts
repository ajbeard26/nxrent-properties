import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { gateOwnerOrTeamWorkspace } from "@/lib/owner-workspace-gate";
import { ownerPrimaryNeedsEmailVerification } from "@/lib/owner-email-verification";
import { isDemoSessionUser } from "@/lib/demo-sandbox";
import { isActiveGuidedSandbox, sandboxHoursLeft } from "@/lib/guided-sandbox";
import { getOwnerAccessContext } from "@/lib/owner-permissions";
import { jsonNotLoggedIn } from "@/lib/json-not-logged-in";
import { getSessionUserLite } from "@/lib/session";
import { canAccessTenantPortal } from "@/lib/tenant-portal-access";

export async function GET(req: Request) {
  const user = await getSessionUserLite();
  if (!user) {
    return jsonNotLoggedIn(req);
  }

  const g = await gateOwnerOrTeamWorkspace(req, user);
  if (g) return g;

  const ctx = await getOwnerAccessContext(user);
  if (!ctx) {
    return NextResponse.json({ error: "Owner account required" }, { status: 403 });
  }

  const owner = await prisma.salonOwner.findUnique({
    where: { id: ctx.ownerId },
    select: {
      id: true,
      userId: true,
      email: true,
      name: true,
      salonName: true,
      selectedPlan: true,
      propertiesModuleEnabled: true,
      isGuidedSandbox: true,
      sandboxExpiresAt: true,
      sandboxConvertedAt: true,
      sandboxTryProgress: true,
      sandboxTooltipsSeen: true,
    },
  });
  if (!owner) {
    return NextResponse.json({ error: "Owner workspace not found" }, { status: 404 });
  }
  const guidedSandbox = isActiveGuidedSandbox(owner);

  const displayName =
    user.name?.trim() || owner.name?.trim() || (user.role === "TENANT" ? user.email : null) || null;
  const locationRows = await prisma.location.findMany({
    where: { ownerId: owner.id },
    select: { id: true, name: true },
    orderBy: { createdAt: "asc" },
  });
  const locations = locationRows.map((loc) => ({ id: loc.id, name: loc.name }));

  const needsEmailVerification =
    user.role === "OWNER"
      ? await ownerPrimaryNeedsEmailVerification({
          id: user.id,
          role: user.role,
          ownerEmailVerifiedAt: user.ownerEmailVerifiedAt,
          salonOwner: user.salonOwner ? { userId: user.salonOwner.userId } : null,
        })
      : false;

  return NextResponse.json({
    email: user.email,
    name: displayName,
    salonName: owner.salonName || "",
    ownerName: owner.name || displayName || "",
    selectedPlan: owner.selectedPlan,
    propertiesModuleEnabled: owner.propertiesModuleEnabled === true,
    isDemo: isDemoSessionUser(user) || guidedSandbox,
    isGuidedSandbox: guidedSandbox,
    sandboxExpiresAt: guidedSandbox ? owner.sandboxExpiresAt?.toISOString() ?? null : null,
    sandboxHoursLeft: guidedSandbox ? sandboxHoursLeft(owner.sandboxExpiresAt) : null,
    sandboxDaysLeft: guidedSandbox ? sandboxHoursLeft(owner.sandboxExpiresAt) : null,
    sandboxTryProgress: guidedSandbox ? owner.sandboxTryProgress ?? {} : null,
    sandboxTooltipsSeen: guidedSandbox ? owner.sandboxTooltipsSeen ?? [] : null,
    locations,
    needsEmailVerification,
    isTeamMember: ctx.role.type !== "PRIMARY_OWNER",
    hasRenterPortalAccess: canAccessTenantPortal(user),
    workspaceAccessLabel: ctx.role.type === "PRIMARY_OWNER" ? "Owner" : "Staff",
    permissions: Array.from(ctx.permissions),
    ownerVerifyExpiresAt:
      needsEmailVerification && user.ownerVerifyExpiresAt
        ? user.ownerVerifyExpiresAt.toISOString()
        : null,
  });
}
