import {
  asOptionalTrimmedString,
  asTrimmedString,
  InputValidationError,
  readJsonObject,
} from "@/lib/api-input";
import { limitAuthenticatedRequest } from "@/lib/authenticated-rate-limit";
import { prisma } from "@/lib/prisma";
import { recordOwnerWorkspaceAudit } from "@/lib/owner-workspace-audit";
import { gatePropertiesOwnerApi, noStoreJson } from "@/lib/properties-owner-gate";

export async function GET(req: Request) {
  const gated = await gatePropertiesOwnerApi(req, "properties.read");
  if ("error" in gated) return gated.error;
  const { ctx } = gated;

  const url = new URL(req.url);
  const propertyId = url.searchParams.get("propertyId")?.trim() || "";
  const status = url.searchParams.get("status")?.trim() || "";

  const fees = await prisma.propertyApplicationFee.findMany({
    where: {
      ownerId: ctx.ownerId,
      ...(propertyId ? { propertyId } : {}),
      ...(status
        ? {
            status: status as "DRAFT" | "REQUESTED" | "PAID" | "WAIVED" | "CANCELLED",
          }
        : { status: { in: ["REQUESTED", "DRAFT", "PAID"] } }),
    },
    orderBy: { requestedAt: "desc" },
    take: 100,
    select: {
      id: true,
      propertyId: true,
      unitId: true,
      applicantName: true,
      applicantEmail: true,
      amountCents: true,
      status: true,
      note: true,
      requestedAt: true,
      paidAt: true,
      waivedAt: true,
      cancelledAt: true,
      property: { select: { id: true, name: true } },
      unit: { select: { id: true, name: true } },
    },
  });

  return noStoreJson({
    fees: fees.map((f) => ({
      id: f.id,
      propertyId: f.propertyId,
      propertyName: f.property.name,
      unitId: f.unitId,
      unitName: f.unit?.name ?? null,
      applicantName: f.applicantName,
      applicantEmail: f.applicantEmail,
      amountCents: f.amountCents,
      status: f.status,
      note: f.note,
      requestedAt: f.requestedAt.toISOString(),
      paidAt: f.paidAt?.toISOString() ?? null,
      waivedAt: f.waivedAt?.toISOString() ?? null,
      cancelledAt: f.cancelledAt?.toISOString() ?? null,
    })),
  });
}

export async function POST(req: Request) {
  const gated = await gatePropertiesOwnerApi(req, "properties.write");
  if ("error" in gated) return gated.error;
  const { ctx } = gated;

  const limited = await limitAuthenticatedRequest(req, "properties-app-fee", ctx.actorUserId, {
    perIp: 30,
    perUser: 20,
    windowMs: 60_000,
  });
  if (limited) return limited;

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
    const propertyId = asTrimmedString(body.propertyId, "propertyId", { min: 1, max: 80 });
    const unitId = asOptionalTrimmedString(body.unitId, { max: 80 });
    const applicantName = asTrimmedString(body.applicantName, "applicantName", { min: 1, max: 200 });
    const applicantEmail = asTrimmedString(body.applicantEmail, "applicantEmail", {
      min: 3,
      max: 320,
    }).toLowerCase();
    const amountCents = Math.max(0, Math.floor(Number(body.amountCents ?? 0)));
    if (!Number.isFinite(amountCents) || amountCents <= 0) {
      return noStoreJson({ error: "amountCents must be a positive integer" }, { status: 400 });
    }
    const note = asOptionalTrimmedString(body.note, { max: 500 });

    const property = await prisma.managedProperty.findFirst({
      where: { id: propertyId, ownerId: ctx.ownerId },
      select: { id: true },
    });
    if (!property) return noStoreJson({ error: "Property not found" }, { status: 404 });

    if (unitId) {
      const unit = await prisma.propertyUnit.findFirst({
        where: { id: unitId, ownerId: ctx.ownerId, propertyId: property.id },
        select: { id: true },
      });
      if (!unit) return noStoreJson({ error: "Unit not found on this property" }, { status: 400 });
    }

    const fee = await prisma.propertyApplicationFee.create({
      data: {
        ownerId: ctx.ownerId,
        propertyId: property.id,
        unitId: unitId || null,
        applicantName,
        applicantEmail,
        amountCents,
        note: note || null,
        status: "REQUESTED",
        createdByUserId: ctx.actorUserId,
      },
      select: {
        id: true,
        propertyId: true,
        unitId: true,
        applicantName: true,
        applicantEmail: true,
        amountCents: true,
        status: true,
        note: true,
        requestedAt: true,
      },
    });

    void recordOwnerWorkspaceAudit(prisma, {
      ownerId: ctx.ownerId,
      actorUserId: ctx.actorUserId,
      action: "properties.application_fee.requested",
      targetType: "propertyApplicationFee",
      targetId: fee.id,
      meta: {
        propertyId: property.id,
        amountCents,
        applicantEmail,
      },
    });

    return noStoreJson(
      {
        fee: {
          ...fee,
          requestedAt: fee.requestedAt.toISOString(),
        },
      },
      { status: 201 },
    );
  } catch (error) {
    if (error instanceof InputValidationError) {
      return noStoreJson({ error: error.message }, { status: error.status });
    }
    throw error;
  }
}
