import {
  asTrimmedString,
  InputValidationError,
  readJsonObject,
} from "@/lib/api-input";
import { limitAuthenticatedRequest } from "@/lib/authenticated-rate-limit";
import { prisma } from "@/lib/prisma";
import { recordOwnerWorkspaceAudit } from "@/lib/owner-workspace-audit";
import { gatePropertiesOwnerApi, noStoreJson } from "@/lib/properties-owner-gate";

type Ctx = { params: Promise<{ feeId: string }> };

export async function PATCH(req: Request, ctxParams: Ctx) {
  const gated = await gatePropertiesOwnerApi(req, "properties.write");
  if ("error" in gated) return gated.error;
  const { ctx } = gated;
  const { feeId } = await ctxParams.params;

  const limited = await limitAuthenticatedRequest(req, "properties-app-fee-patch", ctx.actorUserId, {
    perIp: 40,
    perUser: 30,
    windowMs: 60_000,
  });
  if (limited) return limited;

  const existing = await prisma.propertyApplicationFee.findFirst({
    where: { id: feeId, ownerId: ctx.ownerId },
    select: { id: true, status: true },
  });
  if (!existing) return noStoreJson({ error: "Application fee not found" }, { status: 404 });

  let body: Record<string, unknown>;
  try {
    body = await readJsonObject(req);
  } catch (error) {
    if (error instanceof InputValidationError) {
      return noStoreJson({ error: error.message }, { status: error.status });
    }
    return noStoreJson({ error: "Invalid request body" }, { status: 400 });
  }

  try {
    const action = asTrimmedString(body.action, "action", { min: 1, max: 40 });
    if (action !== "mark_paid" && action !== "waive" && action !== "cancel") {
      return noStoreJson({ error: "action must be mark_paid, waive, or cancel" }, { status: 400 });
    }
    const now = new Date();
    const data =
      action === "mark_paid"
        ? { status: "PAID" as const, paidAt: now, waivedAt: null, cancelledAt: null }
        : action === "waive"
          ? { status: "WAIVED" as const, waivedAt: now, paidAt: null, cancelledAt: null }
          : { status: "CANCELLED" as const, cancelledAt: now };

    const fee = await prisma.propertyApplicationFee.update({
      where: { id: existing.id },
      data,
      select: {
        id: true,
        status: true,
        paidAt: true,
        waivedAt: true,
        cancelledAt: true,
        amountCents: true,
      },
    });

    void recordOwnerWorkspaceAudit(prisma, {
      ownerId: ctx.ownerId,
      actorUserId: ctx.actorUserId,
      action: `properties.application_fee.${action}`,
      targetType: "propertyApplicationFee",
      targetId: fee.id,
      meta: { previousStatus: existing.status, status: fee.status },
    });

    return noStoreJson({
      fee: {
        ...fee,
        paidAt: fee.paidAt?.toISOString() ?? null,
        waivedAt: fee.waivedAt?.toISOString() ?? null,
        cancelledAt: fee.cancelledAt?.toISOString() ?? null,
      },
    });
  } catch (error) {
    if (error instanceof InputValidationError) {
      return noStoreJson({ error: error.message }, { status: error.status });
    }
    throw error;
  }
}
