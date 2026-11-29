import {
  asEnum,
  asTrimmedString,
  InputValidationError,
  readJsonObject,
} from "@/lib/api-input";
import { limitAuthenticatedRequest } from "@/lib/authenticated-rate-limit";
import { prisma } from "@/lib/prisma";
import { recordOwnerWorkspaceAudit } from "@/lib/owner-workspace-audit";
import { gatePropertiesOwnerApi, noStoreJson } from "@/lib/properties-owner-gate";

const UNIT_TYPES = ["RESIDENTIAL", "COMMERCIAL", "OTHER"] as const;
const OCCUPANCY = ["VACANT", "OCCUPIED", "NOTICE"] as const;

type Ctx = { params: Promise<{ id: string }> };

export async function POST(req: Request, ctxParams: Ctx) {
  const gated = await gatePropertiesOwnerApi(req, "properties.write");
  if ("error" in gated) return gated.error;
  const { ctx } = gated;
  const { id: propertyId } = await ctxParams.params;

  const limited = await limitAuthenticatedRequest(req, "properties-unit-create", ctx.actorUserId, {
    perIp: 40,
    perUser: 30,
    windowMs: 60_000,
  });
  if (limited) return limited;

  const property = await prisma.managedProperty.findFirst({
    where: { id: propertyId, ownerId: ctx.ownerId },
    select: { id: true },
  });
  if (!property) return noStoreJson({ error: "Property not found" }, { status: 404 });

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
    const name = asTrimmedString(body.name, "name", { min: 1, max: 120 });
    const type = asEnum(body.type, "type", UNIT_TYPES, "RESIDENTIAL");
    const occupancyStatus = asEnum(body.occupancyStatus, "occupancyStatus", OCCUPANCY, "VACANT");
    const askingRentCents = Math.max(0, Math.floor(Number(body.askingRentCents ?? 0)));

    const unit = await prisma.propertyUnit.create({
      data: {
        ownerId: ctx.ownerId,
        propertyId: property.id,
        name,
        type,
        occupancyStatus,
        askingRentCents,
      },
      select: {
        id: true,
        name: true,
        type: true,
        occupancyStatus: true,
        askingRentCents: true,
      },
    });

    void recordOwnerWorkspaceAudit(prisma, {
      ownerId: ctx.ownerId,
      actorUserId: ctx.actorUserId,
      action: "properties.unit.created",
      targetType: "propertyUnit",
      targetId: unit.id,
      meta: { propertyId: property.id, name: unit.name },
    });

    return noStoreJson({ unit }, { status: 201 });
  } catch (error) {
    if (error instanceof InputValidationError) {
      return noStoreJson({ error: error.message }, { status: error.status });
    }
    throw error;
  }
}
