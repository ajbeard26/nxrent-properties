import {
  asEnum,
  InputValidationError,
  readJsonObject,
} from "@/lib/api-input";
import { limitAuthenticatedRequest } from "@/lib/authenticated-rate-limit";
import { prisma } from "@/lib/prisma";
import { recordOwnerWorkspaceAudit } from "@/lib/owner-workspace-audit";
import { getPropertyLeaseBalanceCents } from "@/lib/properties-ledger";
import { gatePropertiesOwnerApi, noStoreJson } from "@/lib/properties-owner-gate";

const LEASE_STATUSES = ["DRAFT", "ACTIVE", "ENDED", "ARCHIVED"] as const;

type Ctx = { params: Promise<{ leaseId: string }> };

export async function GET(req: Request, ctxParams: Ctx) {
  const gated = await gatePropertiesOwnerApi(req, "properties.read");
  if ("error" in gated) return gated.error;
  const { ctx } = gated;
  const { leaseId } = await ctxParams.params;

  const lease = await prisma.propertyLease.findFirst({
    where: { id: leaseId, ownerId: ctx.ownerId },
    select: {
      id: true,
      status: true,
      startDate: true,
      endDate: true,
      agreedRentCents: true,
      dueDay: true,
      archivedAt: true,
      property: { select: { id: true, name: true } },
      unit: { select: { id: true, name: true, askingRentCents: true } },
      tenants: {
        select: {
          isPrimary: true,
          tenant: { select: { id: true, name: true, email: true, phone: true } },
        },
      },
      ledgerEntries: {
        orderBy: { occurredAt: "desc" },
        select: {
          id: true,
          type: true,
          amountCents: true,
          description: true,
          occurredAt: true,
          createdAt: true,
        },
      },
      notices: {
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          title: true,
          status: true,
          publishedAt: true,
          createdAt: true,
        },
      },
    },
  });
  if (!lease) return noStoreJson({ error: "Lease not found" }, { status: 404 });

  const balanceCents = await getPropertyLeaseBalanceCents({
    ownerId: ctx.ownerId,
    leaseId: lease.id,
  });

  return noStoreJson({
    lease: {
      id: lease.id,
      status: lease.status,
      startDate: lease.startDate.toISOString().slice(0, 10),
      endDate: lease.endDate?.toISOString().slice(0, 10) ?? null,
      agreedRentCents: lease.agreedRentCents,
      dueDay: lease.dueDay,
      archivedAt: lease.archivedAt?.toISOString() ?? null,
      balanceCents,
      property: lease.property,
      unit: lease.unit,
      tenants: lease.tenants.map((t) => ({
        ...t.tenant,
        isPrimary: t.isPrimary,
      })),
      ledger: lease.ledgerEntries.map((e) => ({
        ...e,
        occurredAt: e.occurredAt.toISOString(),
        createdAt: e.createdAt.toISOString(),
      })),
      notices: lease.notices.map((n) => ({
        ...n,
        publishedAt: n.publishedAt?.toISOString() ?? null,
        createdAt: n.createdAt.toISOString(),
      })),
    },
  });
}

export async function PATCH(req: Request, ctxParams: Ctx) {
  const gated = await gatePropertiesOwnerApi(req, "properties.write");
  if ("error" in gated) return gated.error;
  const { ctx } = gated;
  const { leaseId } = await ctxParams.params;

  const limited = await limitAuthenticatedRequest(req, "properties-lease-patch", ctx.actorUserId, {
    perIp: 40,
    perUser: 30,
    windowMs: 60_000,
  });
  if (limited) return limited;

  const existing = await prisma.propertyLease.findFirst({
    where: { id: leaseId, ownerId: ctx.ownerId },
    select: { id: true, unitId: true },
  });
  if (!existing) return noStoreJson({ error: "Lease not found" }, { status: 404 });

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
      const lease = await prisma.propertyLease.update({
        where: { id: existing.id },
        data: { status: "ARCHIVED", archivedAt: new Date() },
        select: { id: true, status: true, archivedAt: true },
      });
      void recordOwnerWorkspaceAudit(prisma, {
        ownerId: ctx.ownerId,
        actorUserId: ctx.actorUserId,
        action: "properties.lease.archived",
        targetType: "propertyLease",
        targetId: lease.id,
      });
      return noStoreJson({
        lease: { ...lease, archivedAt: lease.archivedAt?.toISOString() ?? null },
      });
    }

    const data: {
      status?: (typeof LEASE_STATUSES)[number];
      agreedRentCents?: number;
      dueDay?: number;
      endDate?: Date | null;
      archivedAt?: Date | null;
    } = {};

    if (body.status != null) data.status = asEnum(body.status, "status", LEASE_STATUSES);
    if (body.agreedRentCents != null) {
      data.agreedRentCents = Math.max(0, Math.floor(Number(body.agreedRentCents)));
    }
    if (body.dueDay != null) {
      data.dueDay = Math.min(28, Math.max(1, Math.floor(Number(body.dueDay))));
    }
    if (body.endDate !== undefined) {
      const raw = typeof body.endDate === "string" ? body.endDate.trim() : "";
      data.endDate = raw ? new Date(`${raw.slice(0, 10)}T12:00:00.000Z`) : null;
    }

    const lease = await prisma.propertyLease.update({
      where: { id: existing.id },
      data,
      select: { id: true, status: true, agreedRentCents: true, dueDay: true },
    });

    if (data.status === "ACTIVE") {
      await prisma.propertyUnit.update({
        where: { id: existing.unitId },
        data: { occupancyStatus: "OCCUPIED" },
      });
    } else if (data.status === "ENDED" || data.status === "ARCHIVED") {
      const otherActive = await prisma.propertyLease.count({
        where: {
          unitId: existing.unitId,
          id: { not: existing.id },
          status: "ACTIVE",
          archivedAt: null,
        },
      });
      if (otherActive === 0) {
        await prisma.propertyUnit.update({
          where: { id: existing.unitId },
          data: { occupancyStatus: "VACANT" },
        });
      }
    }

    void recordOwnerWorkspaceAudit(prisma, {
      ownerId: ctx.ownerId,
      actorUserId: ctx.actorUserId,
      action: "properties.lease.updated",
      targetType: "propertyLease",
      targetId: lease.id,
    });

    return noStoreJson({ lease });
  } catch (error) {
    if (error instanceof InputValidationError) {
      return noStoreJson({ error: error.message }, { status: error.status });
    }
    throw error;
  }
}
