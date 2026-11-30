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
import {
  parsePropertyUnitDetailsFromBody,
  PROPERTY_UNIT_DETAIL_SELECT,
  serializePropertyUnitDetails,
} from "@/lib/properties-unit-details";

const UNIT_TYPES = ["RESIDENTIAL", "COMMERCIAL", "OTHER"] as const;
const OCCUPANCY = ["VACANT", "OCCUPIED", "NOTICE"] as const;

type Ctx = { params: Promise<{ unitId: string }> };

export async function PATCH(req: Request, ctxParams: Ctx) {
  const gated = await gatePropertiesOwnerApi(req, "properties.write");
  if ("error" in gated) return gated.error;
  const { ctx } = gated;
  const { unitId } = await ctxParams.params;

  const limited = await limitAuthenticatedRequest(req, "properties-unit-patch", ctx.actorUserId, {
    perIp: 40,
    perUser: 30,
    windowMs: 60_000,
  });
  if (limited) return limited;

  const existing = await prisma.propertyUnit.findFirst({
    where: { id: unitId, ownerId: ctx.ownerId },
    select: { id: true },
  });
  if (!existing) return noStoreJson({ error: "Unit not found" }, { status: 404 });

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
    if (body.archive === true) {
      const unit = await prisma.propertyUnit.update({
        where: { id: existing.id },
        data: { archivedAt: new Date() },
        select: { id: true, archivedAt: true },
      });
      void recordOwnerWorkspaceAudit(prisma, {
        ownerId: ctx.ownerId,
        actorUserId: ctx.actorUserId,
        action: "properties.unit.archived",
        targetType: "propertyUnit",
        targetId: unit.id,
      });
      return noStoreJson({ unit: { ...unit, archivedAt: unit.archivedAt?.toISOString() ?? null } });
    }

    const data: {
      name?: string;
      type?: (typeof UNIT_TYPES)[number];
      occupancyStatus?: (typeof OCCUPANCY)[number];
      askingRentCents?: number;
      squareFeet?: number | null;
      bedrooms?: number | null;
      bathrooms?: number | null;
      floorLabel?: string | null;
      whatsIncluded?: string | null;
      description?: string | null;
    } = {};
    if (body.name != null) data.name = asTrimmedString(body.name, "name", { min: 1, max: 120 });
    if (body.type != null) data.type = asEnum(body.type, "type", UNIT_TYPES);
    if (body.occupancyStatus != null) {
      data.occupancyStatus = asEnum(body.occupancyStatus, "occupancyStatus", OCCUPANCY);
    }
    if (body.askingRentCents != null) {
      data.askingRentCents = Math.max(0, Math.floor(Number(body.askingRentCents)));
    }
    Object.assign(data, parsePropertyUnitDetailsFromBody(body));

    const unit = await prisma.propertyUnit.update({
      where: { id: existing.id },
      data,
      select: PROPERTY_UNIT_DETAIL_SELECT,
    });

    void recordOwnerWorkspaceAudit(prisma, {
      ownerId: ctx.ownerId,
      actorUserId: ctx.actorUserId,
      action: "properties.unit.updated",
      targetType: "propertyUnit",
      targetId: unit.id,
    });

    return noStoreJson({
      unit: {
        id: unit.id,
        name: unit.name,
        type: unit.type,
        occupancyStatus: unit.occupancyStatus,
        askingRentCents: unit.askingRentCents,
        ...serializePropertyUnitDetails(unit),
      },
    });
  } catch (error) {
    if (error instanceof InputValidationError) {
      return noStoreJson({ error: error.message }, { status: error.status });
    }
    throw error;
  }
}
