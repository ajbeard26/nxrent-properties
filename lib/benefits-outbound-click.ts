import "server-only";

import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUserLite } from "@/lib/session";
import { getOwnerAccessContext } from "@/lib/owner-permissions";
import { canAccessTenantPortal } from "@/lib/tenant-portal-access";
import { assertTenantPortalApi } from "@/lib/owner-workspace-gate";
import { canUseBenefitsClub } from "@/lib/plans";
import { limitAuthenticatedRequest } from "@/lib/authenticated-rate-limit";
import { recordOwnerWorkspaceAudit } from "@/lib/owner-workspace-audit";
import { benefitsCityForTenant } from "@/lib/benefits-workspace-city";

const TARGETS = new Set(["viator", "trip", "trip-hotels"]);
const TABS = new Set(["hotels", "flights", "trains", "cars", "tours"]);

function clip(value: unknown, max: number) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, max);
}

/** Append-only click log for Benefits outbound links. Does not store the destination URL. */
export async function recordBenefitOutboundClick(req: Request, source: "owner" | "portal") {
  const user = await getSessionUserLite();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });

  const limited = await limitAuthenticatedRequest(req, "benefits-click", user.id, {
    perIp: 80,
    perUser: 60,
    windowMs: 60 * 60 * 1000,
  });
  if (limited) return limited;

  let ownerId: string | null = null;
  let plan: string | null = null;

  if (source === "portal" || (canAccessTenantPortal(user) && user.role === "TENANT")) {
    const lock = await assertTenantPortalApi(req, user);
    if (lock) return lock;
    const tenantId = user.tenant?.id;
    if (!tenantId) return NextResponse.json({ error: "Renter account required" }, { status: 403 });
    const city = await benefitsCityForTenant(tenantId);
    ownerId = city.ownerId;
  } else {
    const ctx = await getOwnerAccessContext(user);
    ownerId = ctx?.ownerId ?? null;
  }

  if (!ownerId) return NextResponse.json({ error: "Unable to resolve workspace" }, { status: 403 });

  const owner = await prisma.salonOwner.findUnique({
    where: { id: ownerId },
    select: { selectedPlan: true },
  });
  plan = owner?.selectedPlan ?? null;
  if (!canUseBenefitsClub(plan)) {
    return NextResponse.json({ error: "Benefits Center requires Growth or Scale" }, { status: 403 });
  }

  const body = (await req.json().catch(() => null)) as {
    target?: unknown;
    city?: unknown;
    tab?: unknown;
    productCode?: unknown;
  } | null;
  const target = clip(body?.target, 40);
  if (!target || !TARGETS.has(target)) {
    return NextResponse.json({ error: "Unknown benefit" }, { status: 400 });
  }
  const tabRaw = clip(body?.tab, 20);
  const tab = tabRaw && TABS.has(tabRaw) ? tabRaw : null;
  const city = clip(body?.city, 80);
  const productCode = clip(body?.productCode, 40);

  await recordOwnerWorkspaceAudit(prisma, {
    ownerId,
    actorUserId: user.id,
    action: "benefits.outbound_click",
    targetType: "benefit",
    targetId: target,
    meta: {
      source,
      ...(city ? { city } : {}),
      ...(tab ? { tab } : {}),
      ...(productCode ? { productCode } : {}),
    },
  });

  return NextResponse.json({ ok: true });
}
