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
import { getPropertyLeaseBalanceCents } from "@/lib/properties-ledger";
import { gatePropertiesOwnerApi, noStoreJson } from "@/lib/properties-owner-gate";

const PROPERTY_TYPES = ["RESIDENTIAL", "COMMERCIAL", "MIXED_USE"] as const;

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: Request, ctxParams: Ctx) {
  const gated = await gatePropertiesOwnerApi(req, "properties.read");
  if ("error" in gated) return gated.error;
  const { ctx } = gated;
  const { id } = await ctxParams.params;

  const property = await prisma.managedProperty.findFirst({
    where: { id, ownerId: ctx.ownerId },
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
      updatedAt: true,
      units: {
        orderBy: { name: "asc" },
        select: {
          id: true,
          name: true,
          type: true,
          occupancyStatus: true,
          askingRentCents: true,
          squareFeet: true,
          bedrooms: true,
          bathrooms: true,
          floorLabel: true,
          whatsIncluded: true,
          description: true,
          archivedAt: true,
          leases: {
            where: { archivedAt: null },
            orderBy: { createdAt: "desc" },
            select: {
              id: true,
              status: true,
              startDate: true,
              endDate: true,
              agreedRentCents: true,
              dueDay: true,
              tenants: {
                select: {
                  isPrimary: true,
                  tenant: { select: { id: true, name: true, email: true } },
                },
              },
            },
          },
        },
      },
    },
  });

  if (!property) return noStoreJson({ error: "Property not found" }, { status: 404 });

  const leaseIds = property.units.flatMap((u) => u.leases.map((l) => l.id));
  const agreementRows =
    leaseIds.length === 0
      ? []
      : await prisma.agreementDocument.findMany({
          where: {
            ownerId: ctx.ownerId,
            propertyLeaseId: { in: leaseIds },
            archivedAt: null,
            status: { not: "ARCHIVED" },
          },
          orderBy: { lastActivityAt: "desc" },
          select: {
            id: true,
            title: true,
            status: true,
            propertyLeaseId: true,
            lastActivityAt: true,
          },
        });
  const agreementByLease = new Map<string, (typeof agreementRows)[number]>();
  for (const row of agreementRows) {
    if (!row.propertyLeaseId || agreementByLease.has(row.propertyLeaseId)) continue;
    agreementByLease.set(row.propertyLeaseId, row);
  }

  const leasesWithBalance = [];
  for (const unit of property.units) {
    for (const lease of unit.leases) {
      const balanceCents = await getPropertyLeaseBalanceCents({
        ownerId: ctx.ownerId,
        leaseId: lease.id,
      });
      const agreement = agreementByLease.get(lease.id) || null;
      leasesWithBalance.push({
        ...lease,
        startDate: lease.startDate.toISOString().slice(0, 10),
        endDate: lease.endDate?.toISOString().slice(0, 10) ?? null,
        balanceCents,
        unitId: unit.id,
        unitName: unit.name,
        agreement: agreement
          ? {
              id: agreement.id,
              title: agreement.title,
              status: agreement.status,
              lastActivityAt: agreement.lastActivityAt.toISOString(),
            }
          : null,
      });
    }
  }

  return noStoreJson({
    property: {
      ...property,
      archivedAt: property.archivedAt?.toISOString() ?? null,
      createdAt: property.createdAt.toISOString(),
      updatedAt: property.updatedAt.toISOString(),
      units: property.units.map((u) => {
        const activeLease =
          u.leases.find((l) => l.status === "ACTIVE") ||
          u.leases.find((l) => l.status === "DRAFT") ||
          null;
        const occupants = (activeLease?.tenants || [])
          .slice()
          .sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary))
          .map((t) => ({
            id: t.tenant.id,
            name: t.tenant.name,
            email: t.tenant.email,
            isPrimary: t.isPrimary,
          }));
        const derivedStatus =
          activeLease?.status === "ACTIVE"
            ? "OCCUPIED"
            : activeLease?.status === "DRAFT"
              ? u.occupancyStatus === "NOTICE"
                ? "NOTICE"
                : u.occupancyStatus
              : u.occupancyStatus;
        return {
          id: u.id,
          name: u.name,
          type: u.type,
          occupancyStatus: derivedStatus === "OCCUPIED" ? "OCCUPIED" : u.occupancyStatus,
          askingRentCents: u.askingRentCents,
          squareFeet: u.squareFeet,
          bedrooms: u.bedrooms,
          bathrooms: u.bathrooms,
          floorLabel: u.floorLabel,
          whatsIncluded: u.whatsIncluded,
          description: u.description,
          archivedAt: u.archivedAt?.toISOString() ?? null,
          currentLease: activeLease
            ? {
                id: activeLease.id,
                status: activeLease.status,
                agreedRentCents: activeLease.agreedRentCents,
                startDate: activeLease.startDate.toISOString().slice(0, 10),
                endDate: activeLease.endDate?.toISOString().slice(0, 10) ?? null,
              }
            : null,
          occupants,
        };
      }),
      leases: leasesWithBalance,
    },
  });
}

export async function PATCH(req: Request, ctxParams: Ctx) {
  const gated = await gatePropertiesOwnerApi(req, "properties.write");
  if ("error" in gated) return gated.error;
  const { ctx } = gated;
  const { id } = await ctxParams.params;

  const limited = await limitAuthenticatedRequest(req, "properties-patch", ctx.actorUserId, {
    perIp: 40,
    perUser: 30,
    windowMs: 60_000,
  });
  if (limited) return limited;

  const existing = await prisma.managedProperty.findFirst({
    where: { id, ownerId: ctx.ownerId },
    select: { id: true, status: true },
  });
  if (!existing) return noStoreJson({ error: "Property not found" }, { status: 404 });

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
      const updated = await prisma.managedProperty.update({
        where: { id: existing.id },
        data: { status: "ARCHIVED", archivedAt: new Date() },
        select: { id: true, status: true, archivedAt: true },
      });
      void recordOwnerWorkspaceAudit(prisma, {
        ownerId: ctx.ownerId,
        actorUserId: ctx.actorUserId,
        action: "properties.property.archived",
        targetType: "managedProperty",
        targetId: updated.id,
      });
      return noStoreJson({
        property: {
          ...updated,
          archivedAt: updated.archivedAt?.toISOString() ?? null,
        },
      });
    }

    const data: {
      name?: string;
      addressLine1?: string;
      addressLine2?: string | null;
      city?: string;
      state?: string;
      postalCode?: string;
      country?: string;
      type?: (typeof PROPERTY_TYPES)[number];
      status?: "ACTIVE" | "ARCHIVED";
      archivedAt?: Date | null;
    } = {};

    if (body.name != null) data.name = asTrimmedString(body.name, "name", { min: 1, max: 200 });
    if (body.addressLine1 != null) {
      data.addressLine1 = asTrimmedString(body.addressLine1, "addressLine1", { min: 1, max: 200 });
    }
    if (body.addressLine2 !== undefined) {
      data.addressLine2 = asOptionalTrimmedString(body.addressLine2, { max: 200 }) || null;
    }
    if (body.city != null) data.city = asTrimmedString(body.city, "city", { min: 1, max: 100 });
    if (body.state != null) data.state = asTrimmedString(body.state, "state", { min: 1, max: 40 });
    if (body.postalCode != null) {
      data.postalCode = asTrimmedString(body.postalCode, "postalCode", { min: 1, max: 20 });
    }
    if (body.country != null) {
      data.country = (asOptionalTrimmedString(body.country, { max: 2 }) || "US").toUpperCase();
    }
    if (body.type != null) data.type = asEnum(body.type, "type", PROPERTY_TYPES);
    if (body.status === "ACTIVE") {
      data.status = "ACTIVE";
      data.archivedAt = null;
    }

    const updated = await prisma.managedProperty.update({
      where: { id: existing.id },
      data,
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
      },
    });

    void recordOwnerWorkspaceAudit(prisma, {
      ownerId: ctx.ownerId,
      actorUserId: ctx.actorUserId,
      action: "properties.property.updated",
      targetType: "managedProperty",
      targetId: updated.id,
    });

    return noStoreJson({
      property: {
        ...updated,
        archivedAt: updated.archivedAt?.toISOString() ?? null,
      },
    });
  } catch (error) {
    if (error instanceof InputValidationError) {
      return noStoreJson({ error: error.message }, { status: error.status });
    }
    throw error;
  }
}
