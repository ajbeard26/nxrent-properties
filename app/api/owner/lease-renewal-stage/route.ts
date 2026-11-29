import { NextResponse } from "next/server";
import { gateOwnerOrTeamWorkspace } from "@/lib/owner-workspace-gate";
import { getOwnerAccessContext, hasOwnerPermission, ownerTenantWhere } from "@/lib/owner-permissions";
import { prisma } from "@/lib/prisma";
import type { LeaseRenewalOwnerStage } from "@/generated/prisma/client";
import { InputValidationError, asEnum, asTrimmedString, readJsonObject } from "@/lib/api-input";
import { requireRole } from "@/lib/require-role";

const STAGES: LeaseRenewalOwnerStage[] = ["IDLE", "NEEDS_FOLLOW_UP", "IN_PROGRESS", "COMPLETE"];

/** Owner updates persisted renewal follow-through stage (Renewals tab + alerts). */
export async function PATCH(req: Request) {
  const user = await requireRole("OWNER", { message: "Owner session required" });
  if (user instanceof NextResponse) return user;

  const ws = await gateOwnerOrTeamWorkspace(req, user);
  if (ws) return ws;

  const ctx = await getOwnerAccessContext(user);
  if (!ctx || !hasOwnerPermission(ctx, "tenants.write")) {
    return NextResponse.json({ error: "Permission denied" }, { status: 403 });
  }

  let tenantId = "";
  let stage: LeaseRenewalOwnerStage;
  try {
    const body = await readJsonObject(req);
    tenantId = asTrimmedString(body.tenantId, "tenantId");
    stage = asEnum(body.stage, "stage", STAGES);
  } catch (error) {
    if (error instanceof InputValidationError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const tenant = await prisma.tenant.findFirst({
    where: { id: tenantId, ...ownerTenantWhere(ctx) },
    select: { id: true },
  });
  if (!tenant) {
    return NextResponse.json({ error: "Renter not found" }, { status: 404 });
  }

  await prisma.tenant.update({
    where: { id: tenantId },
    data: {
      leaseRenewalOwnerStage: stage,
      leaseRenewalOwnerStageAt: new Date(),
    },
  });

  return NextResponse.json({ success: true, stage });
}
