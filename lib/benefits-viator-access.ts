import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUserLite } from "@/lib/session";
import { assertTenantPortalApi } from "@/lib/owner-workspace-gate";
import { canUseBenefitsClub } from "@/lib/plans";
import { canAccessTenantPortal } from "@/lib/tenant-portal-access";

type BenefitsAccess =
  | { ok: true; plan: string }
  | { ok: false; response: NextResponse };

async function resolveTenantBenefitsPlan(
  req: Request,
  user: NonNullable<Awaited<ReturnType<typeof getSessionUserLite>>>,
): Promise<BenefitsAccess> {
  const lock = await assertTenantPortalApi(req, user);
  if (lock) return { ok: false, response: lock };

  const tenantId = user.tenant?.id;
  if (!tenantId) {
    return { ok: false, response: NextResponse.json({ error: "Renter account required" }, { status: 403 }) };
  }

  const tenantRow = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: { location: { select: { ownerId: true } } },
  });
  const ownerId = tenantRow?.location?.ownerId;
  if (!ownerId) {
    return { ok: false, response: NextResponse.json({ error: "Unable to resolve workspace" }, { status: 403 }) };
  }

  const owner = await prisma.salonOwner.findUnique({
    where: { id: ownerId },
    select: { selectedPlan: true },
  });
  const plan = owner?.selectedPlan ?? "SOLO";
  if (!canUseBenefitsClub(plan)) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Benefits Center requires Growth or Scale" }, { status: 403 }),
    };
  }
  return { ok: true, plan };
}

/** Owner or tenant with Growth+ benefits access. */
export async function assertBenefitsClubApiAccess(
  req: Request,
): Promise<BenefitsAccess> {
  const user = await getSessionUserLite();
  if (!user) {
    return { ok: false, response: NextResponse.json({ error: "Not signed in" }, { status: 401 }) };
  }

  const path = new URL(req.url).pathname;
  const preferTenantPortal =
    canAccessTenantPortal(user) &&
    (path.startsWith("/api/portal/") || user.role === "TENANT");

  if (preferTenantPortal) {
    return resolveTenantBenefitsPlan(req, user);
  }

  if (user.role === "OWNER" && user.salonOwner) {
    const plan = user.salonOwner.selectedPlan ?? "SOLO";
    if (!canUseBenefitsClub(plan)) {
      return {
        ok: false,
        response: NextResponse.json({ error: "Benefits Center requires Growth or Scale" }, { status: 403 }),
      };
    }
    return { ok: true, plan };
  }

  // Dual-access owner without salonOwner row, or other linked-tenant sessions.
  if (canAccessTenantPortal(user)) {
    return resolveTenantBenefitsPlan(req, user);
  }

  return { ok: false, response: NextResponse.json({ error: "Unauthorized" }, { status: 403 }) };
}
