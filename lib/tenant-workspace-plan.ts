import type { PrismaClient } from "@/generated/prisma/client";
import { canUseAutopay } from "@/lib/plans";

type TenantPlanDb = Pick<PrismaClient, "tenant">;

/** Salon owner `selectedPlan` for a renter (suite location first, then tenant location). */
async function findTenantOwnerSelectedPlan(db: TenantPlanDb, tenantId: string) {
  const row = await db.tenant.findUnique({
    where: { id: tenantId },
    select: {
      location: { select: { owner: { select: { selectedPlan: true } } } },
      suite: { select: { location: { select: { owner: { select: { selectedPlan: true } } } } } },
    },
  });
  return row?.suite?.location?.owner?.selectedPlan ?? row?.location?.owner?.selectedPlan ?? null;
}

export async function tenantWorkspaceAllowsAutopay(db: TenantPlanDb, tenantId: string) {
  return canUseAutopay(await findTenantOwnerSelectedPlan(db, tenantId));
}
