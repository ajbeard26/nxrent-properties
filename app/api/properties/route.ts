import {
  asEnum,
  asOptionalTrimmedString,
  asTrimmedString,
  InputValidationError,
  readJsonObject,
} from "@/lib/api-input";
import { limitAuthenticatedRequest } from "@/lib/authenticated-rate-limit";
import { prisma } from "@/lib/prisma";
import { recordOwnerWorkspaceAudit } from "@/lib/owner-workspace-audit";
import { gatePropertiesOwnerApi, noStoreJson } from "@/lib/properties-owner-gate";

const PROPERTY_TYPES = ["RESIDENTIAL", "COMMERCIAL", "MIXED_USE"] as const;

export async function GET(req: Request) {
  const gated = await gatePropertiesOwnerApi(req, "properties.read");
  if ("error" in gated) return gated.error;
  const { ctx } = gated;

  const url = new URL(req.url);
  const q = (url.searchParams.get("q") || "").trim().toLowerCase();
  const status = url.searchParams.get("status");
  const type = url.searchParams.get("type");

  const properties = await prisma.managedProperty.findMany({
    where: {
      ownerId: ctx.ownerId,
      ...(status === "ACTIVE" || status === "ARCHIVED" ? { status } : {}),
      ...(type === "RESIDENTIAL" || type === "COMMERCIAL" || type === "MIXED_USE" ? { type } : {}),
      ...(q
        ? {
            OR: [
              { name: { contains: q, mode: "insensitive" } },
              { addressLine1: { contains: q, mode: "insensitive" } },
              { city: { contains: q, mode: "insensitive" } },
            ],
          }
        : {}),
    },
    orderBy: [{ status: "asc" }, { name: "asc" }],
    select: {
      id: true,
      name: true,
      addressLine1: true,
      addressLine2: true,
      city: true,
      state: true,
      postalCode: true,
      country: true,
      type: true,
      status: true,
      archivedAt: true,
      createdAt: true,
      units: {
        where: { archivedAt: null },
        select: {
          id: true,
          name: true,
          type: true,
          occupancyStatus: true,
          askingRentCents: true,
        },
      },
      leases: {
        where: { status: "ACTIVE", archivedAt: null },
        select: { id: true },
      },
    },
  });

  const summary = {
    propertyCount: properties.filter((p) => p.status === "ACTIVE").length,
    availableUnits: properties.reduce(
      (n, p) => n + p.units.filter((u) => u.occupancyStatus === "VACANT").length,
      0,
    ),
    activeLeases: properties.reduce((n, p) => n + p.leases.length, 0),
  };

  return noStoreJson({
    summary,
    properties: properties.map((p) => ({
      id: p.id,
      name: p.name,
      addressLine1: p.addressLine1,
      addressLine2: p.addressLine2,
      city: p.city,
      state: p.state,
      postalCode: p.postalCode,
      country: p.country,
      type: p.type,
      status: p.status,
      archivedAt: p.archivedAt?.toISOString() ?? null,
      createdAt: p.createdAt.toISOString(),
      unitCount: p.units.length,
      availableUnitCount: p.units.filter((u) => u.occupancyStatus === "VACANT").length,
      activeLeaseCount: p.leases.length,
      units: p.units,
    })),
  });
}

export async function POST(req: Request) {
  const gated = await gatePropertiesOwnerApi(req, "properties.write");
  if ("error" in gated) return gated.error;
  const { ctx } = gated;

  const limited = await limitAuthenticatedRequest(req, "properties-create", ctx.actorUserId, {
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
    const name = asTrimmedString(body.name, "name", { min: 1, max: 200 });
    const addressLine1 = asTrimmedString(body.addressLine1, "addressLine1", { min: 1, max: 200 });
    const addressLine2 = asOptionalTrimmedString(body.addressLine2, { max: 200 });
    const city = asTrimmedString(body.city, "city", { min: 1, max: 100 });
    const state = asTrimmedString(body.state, "state", { min: 1, max: 40 });
    const postalCode = asTrimmedString(body.postalCode, "postalCode", { min: 1, max: 20 });
    const country = (asOptionalTrimmedString(body.country, { max: 2 }) || "US").toUpperCase();
    const type = asEnum(body.type, "type", PROPERTY_TYPES, "RESIDENTIAL");

    const created = await prisma.managedProperty.create({
      data: {
        ownerId: ctx.ownerId,
        name,
        addressLine1,
        addressLine2: addressLine2 || null,
        city,
        state,
        postalCode,
        country,
        type,
      },
      select: {
        id: true,
        name: true,
        addressLine1: true,
        city: true,
        state: true,
        postalCode: true,
        type: true,
        status: true,
      },
    });

    void recordOwnerWorkspaceAudit(prisma, {
      ownerId: ctx.ownerId,
      actorUserId: ctx.actorUserId,
      action: "properties.property.created",
      targetType: "managedProperty",
      targetId: created.id,
      meta: { name: created.name, type: created.type },
    });

    return noStoreJson({ property: created }, { status: 201 });
  } catch (error) {
    if (error instanceof InputValidationError) {
      return noStoreJson({ error: error.message }, { status: error.status });
    }
    throw error;
  }
}
