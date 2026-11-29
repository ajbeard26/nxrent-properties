import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUserLite } from "@/lib/session";
import { gateAndRequireOwnerCtx } from "@/lib/owner-workspace-api";
import type { OwnerPermissionKey } from "@/lib/owner-permission-options";
import { canUseAgreementEnvelopes, isAgreementsFeatureEnabled } from "@/lib/agreements/feature";

export async function requireAgreementsOwner(
  req: Request,
  permission: OwnerPermissionKey = "tenants.write",
) {
  const user = await getSessionUserLite();
  const access = await gateAndRequireOwnerCtx(req, user, permission);
  if ("error" in access) return { error: access.error };

  const featureOn = await isAgreementsFeatureEnabled();
  if (!featureOn) {
    return {
      error: NextResponse.json(
        { error: "Documents & Agreements is not enabled for this workspace yet.", code: "FEATURE_DISABLED" },
        { status: 403 },
      ),
    };
  }

  const owner = await prisma.salonOwner.findUnique({
    where: { id: access.ctx.ownerId },
    select: {
      id: true,
      selectedPlan: true,
      salonName: true,
      name: true,
      signPlusActive: true,
      leaseLandlordDisplayName: true,
    },
  });
  if (!owner) {
    return { error: NextResponse.json({ error: "Not found" }, { status: 404 }) };
  }
  if (!canUseAgreementEnvelopes(owner.selectedPlan)) {
    return {
      error: NextResponse.json(
        { error: "Documents & Agreements requires Growth or Scale.", code: "PLAN_REQUIRED" },
        { status: 403 },
      ),
    };
  }

  return { user, owner, ctx: access.ctx };
}

export function canEditCustomTemplates(plan: string | null | undefined): boolean {
  return canUseAgreementEnvelopes(plan);
}
