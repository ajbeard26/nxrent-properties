import { NextResponse } from "next/server";
import { gateOwnerOrTeamWorkspace } from "@/lib/owner-workspace-gate";
import { getOwnerAccessContext, hasOwnerPermission, ownerTenantWhere } from "@/lib/owner-permissions";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/require-role";
import { canUseRenewals } from "@/lib/plans";

/** Recent renter renew / decline decisions (owner banner + digest). */
export async function GET(req: Request) {
  const user = await requireRole("OWNER", { message: "Owner session required" });
  if (user instanceof NextResponse) return user;

  const ws = await gateOwnerOrTeamWorkspace(req, user);
  if (ws) return ws;

  const ctx = await getOwnerAccessContext(user);
  if (!ctx || !hasOwnerPermission(ctx, "tenants.read")) {
    return NextResponse.json({ error: "Permission denied" }, { status: 403 });
  }

  if (!canUseRenewals(ctx.plan)) {
    return NextResponse.json(
      { error: "Lease renewal alerts require Growth or Scale.", items: [] },
      { status: 403 },
    );
  }

  const since = new Date(Date.now() - 45 * 24 * 60 * 60 * 1000);

  const rows = await prisma.tenant.findMany({
    where: {
      ...ownerTenantWhere(ctx),
      leaseRenewalIntent: { not: "NONE" },
      leaseRenewalRespondedAt: { gte: since },
    },
    orderBy: { leaseRenewalRespondedAt: "desc" },
    take: 12,
    select: {
      id: true,
      name: true,
      leaseEndsAt: true,
      leaseRenewalIntent: true,
      leaseRenewalRespondedAt: true,
      leaseRenewalOwnerStage: true,
      leaseRenewalOwnerStageAt: true,
      suite: { select: { name: true } },
      location: { select: { name: true } },
    },
  });

  return NextResponse.json({
    items: rows.map((t) => ({
      tenantId: t.id,
      tenantName: t.name,
      suiteName: t.suite?.name ?? "Unassigned",
      locationName: t.location.name,
      intent: t.leaseRenewalIntent,
      leaseEndsAt: t.leaseEndsAt?.toISOString() ?? null,
      respondedAt: t.leaseRenewalRespondedAt?.toISOString() ?? null,
      ownerStage: t.leaseRenewalOwnerStage,
      ownerStageAt: t.leaseRenewalOwnerStageAt?.toISOString() ?? null,
    })),
  });
}
