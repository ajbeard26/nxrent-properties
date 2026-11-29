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
  PROPERTY_TICKET_ATTACHMENT_SELECT,
  PROPERTY_TICKET_CATEGORIES,
  PROPERTY_TICKET_PRIORITIES,
  isPropertyTicketStatus,
  serializePropertyTicket,
} from "@/lib/properties-tickets";

export async function GET(req: Request) {
  const gated = await gatePropertiesOwnerApi(req, "properties.read");
  if ("error" in gated) return gated.error;
  const { ctx } = gated;

  const url = new URL(req.url);
  const propertyId = url.searchParams.get("propertyId")?.trim() || "";
  const statusRaw = url.searchParams.get("status")?.trim().toUpperCase() || "";
  const showAll = statusRaw === "ALL";
  const statusFilter =
    !showAll && statusRaw && isPropertyTicketStatus(statusRaw) ? statusRaw : null;

  const tickets = await prisma.propertyTicket.findMany({
    where: {
      ownerId: ctx.ownerId,
      ...(propertyId ? { propertyId } : {}),
      ...(statusFilter
        ? { status: statusFilter }
        : showAll
          ? {}
          : { status: { in: ["OPEN", "IN_PROGRESS"] } }),
    },
    orderBy: [{ status: "asc" }, { createdAt: "desc" }],
    take: 100,
    select: {
      id: true,
      subject: true,
      body: true,
      category: true,
      priority: true,
      status: true,
      propertyId: true,
      unitId: true,
      leaseId: true,
      tenantId: true,
      resolvedAt: true,
      closedAt: true,
      createdAt: true,
      updatedAt: true,
      property: { select: { id: true, name: true } },
      unit: { select: { id: true, name: true } },
      tenant: { select: { id: true, name: true, email: true } },
      attachments: {
        orderBy: { createdAt: "asc" },
        take: 8,
        select: PROPERTY_TICKET_ATTACHMENT_SELECT,
      },
      _count: { select: { replies: true, attachments: true } },
    },
  });

  return noStoreJson({
    tickets: tickets.map((t) => serializePropertyTicket(t)),
  });
}

/** Owner can log a ticket on behalf of a tenant (phone/in-person intake). */
export async function POST(req: Request) {
  const gated = await gatePropertiesOwnerApi(req, "properties.write");
  if ("error" in gated) return gated.error;
  const { ctx } = gated;

  const limited = await limitAuthenticatedRequest(req, "properties-ticket-create", ctx.actorUserId, {
    perIp: 40,
    perUser: 30,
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
    const leaseId = asTrimmedString(body.leaseId, "leaseId", { min: 1, max: 80 });
    const tenantId = asTrimmedString(body.tenantId, "tenantId", { min: 1, max: 80 });
    const subject = asTrimmedString(body.subject, "subject", { min: 1, max: 200 });
    const message = asTrimmedString(body.body, "body", { min: 1, max: 8000 });
    const category = asEnum(body.category, "category", PROPERTY_TICKET_CATEGORIES, "MAINTENANCE");
    const priority = asEnum(body.priority, "priority", PROPERTY_TICKET_PRIORITIES, "NORMAL");

    const lease = await prisma.propertyLease.findFirst({
      where: { id: leaseId, ownerId: ctx.ownerId, archivedAt: null },
      select: {
        id: true,
        propertyId: true,
        unitId: true,
        tenants: { where: { tenantId }, select: { tenantId: true } },
      },
    });
    if (!lease) return noStoreJson({ error: "Lease not found" }, { status: 404 });
    if (!lease.tenants.length) {
      return noStoreJson({ error: "Tenant is not on this lease." }, { status: 400 });
    }

    const ticket = await prisma.propertyTicket.create({
      data: {
        ownerId: ctx.ownerId,
        propertyId: lease.propertyId,
        unitId: lease.unitId,
        leaseId: lease.id,
        tenantId,
        subject,
        body: message,
        category,
        priority,
        status: "OPEN",
      },
      select: {
        id: true,
        subject: true,
        body: true,
        category: true,
        priority: true,
        status: true,
        propertyId: true,
        unitId: true,
        leaseId: true,
        tenantId: true,
        resolvedAt: true,
        closedAt: true,
        createdAt: true,
        updatedAt: true,
        property: { select: { id: true, name: true } },
        unit: { select: { id: true, name: true } },
        tenant: { select: { id: true, name: true, email: true } },
        attachments: { select: PROPERTY_TICKET_ATTACHMENT_SELECT },
        _count: { select: { replies: true, attachments: true } },
      },
    });

    void recordOwnerWorkspaceAudit(prisma, {
      ownerId: ctx.ownerId,
      actorUserId: ctx.actorUserId,
      action: "properties.ticket.created",
      targetType: "propertyTicket",
      targetId: ticket.id,
      meta: { leaseId, tenantId, category },
    });

    return noStoreJson({ ticket: serializePropertyTicket(ticket) }, { status: 201 });
  } catch (error) {
    if (error instanceof InputValidationError) {
      return noStoreJson({ error: error.message }, { status: error.status });
    }
    throw error;
  }
}
