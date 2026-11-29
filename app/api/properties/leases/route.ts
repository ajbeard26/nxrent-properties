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

const LEASE_STATUSES = ["DRAFT", "ACTIVE", "ENDED", "ARCHIVED"] as const;

export async function GET(req: Request) {
  const gated = await gatePropertiesOwnerApi(req, "properties.read");
  if ("error" in gated) return gated.error;
  const { ctx } = gated;

  const leases = await prisma.propertyLease.findMany({
    where: { ownerId: ctx.ownerId, archivedAt: null },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      status: true,
      startDate: true,
      endDate: true,
      agreedRentCents: true,
      dueDay: true,
      property: { select: { id: true, name: true } },
      unit: { select: { id: true, name: true, askingRentCents: true } },
      tenants: {
        select: {
          isPrimary: true,
          tenant: { select: { id: true, name: true, email: true } },
        },
      },
    },
  });

  return noStoreJson({
    leases: leases.map((l) => ({
      id: l.id,
      status: l.status,
      startDate: l.startDate.toISOString().slice(0, 10),
      endDate: l.endDate?.toISOString().slice(0, 10) ?? null,
      agreedRentCents: l.agreedRentCents,
      dueDay: l.dueDay,
      property: l.property,
      unit: l.unit,
      tenants: l.tenants.map((t) => ({
        id: t.tenant.id,
        name: t.tenant.name,
        email: t.tenant.email,
        isPrimary: t.isPrimary,
      })),
    })),
  });
}

export async function POST(req: Request) {
  const gated = await gatePropertiesOwnerApi(req, "properties.write");
  if ("error" in gated) return gated.error;
  const { ctx } = gated;

  const limited = await limitAuthenticatedRequest(req, "properties-lease-create", ctx.actorUserId, {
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
    const unitId = asTrimmedString(body.unitId, "unitId", { min: 1, max: 80 });
    const startDateRaw = asTrimmedString(body.startDate, "startDate", { min: 8, max: 32 });
    const endDateRaw = typeof body.endDate === "string" ? body.endDate.trim() : "";
    const agreedRentCents = Math.max(0, Math.floor(Number(body.agreedRentCents ?? 0)));
    const dueDay = Math.min(28, Math.max(1, Math.floor(Number(body.dueDay ?? 1))));
    const status = asEnum(body.status, "status", LEASE_STATUSES, "DRAFT");
    const tenantIds = Array.isArray(body.tenantIds)
      ? body.tenantIds.filter((id): id is string => typeof id === "string" && id.trim().length > 0)
      : [];

    const unit = await prisma.propertyUnit.findFirst({
      where: { id: unitId, ownerId: ctx.ownerId, archivedAt: null },
      select: { id: true, propertyId: true },
    });
    if (!unit) return noStoreJson({ error: "Unit not found" }, { status: 404 });

    if (tenantIds.length) {
      const tenants = await prisma.propertyTenant.count({
        where: { ownerId: ctx.ownerId, id: { in: tenantIds }, archivedAt: null },
      });
      if (tenants !== tenantIds.length) {
        return noStoreJson({ error: "One or more tenants were not found in this workspace." }, { status: 400 });
      }
    }

    const startDate = new Date(`${startDateRaw.slice(0, 10)}T12:00:00.000Z`);
    const endDate = endDateRaw ? new Date(`${endDateRaw.slice(0, 10)}T12:00:00.000Z`) : null;

    const lease = await prisma.propertyLease.create({
      data: {
        ownerId: ctx.ownerId,
        propertyId: unit.propertyId,
        unitId: unit.id,
        startDate,
        endDate,
        agreedRentCents,
        dueDay,
        status,
        tenants: {
          create: tenantIds.map((tenantId, index) => ({
            tenantId,
            isPrimary: index === 0,
          })),
        },
      },
      select: { id: true, status: true, agreedRentCents: true, dueDay: true },
    });

    if (status === "ACTIVE") {
      await prisma.propertyUnit.update({
        where: { id: unit.id },
        data: { occupancyStatus: "OCCUPIED" },
      });
    }

    void recordOwnerWorkspaceAudit(prisma, {
      ownerId: ctx.ownerId,
      actorUserId: ctx.actorUserId,
      action: "properties.lease.created",
      targetType: "propertyLease",
      targetId: lease.id,
      meta: { unitId: unit.id, status },
    });

    return noStoreJson({ lease }, { status: 201 });
  } catch (error) {
    if (error instanceof InputValidationError) {
      return noStoreJson({ error: error.message }, { status: error.status });
    }
    throw error;
  }
}
