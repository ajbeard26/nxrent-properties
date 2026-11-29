import {
  asEnum,
  InputValidationError,
  readJsonObject,
} from "@/lib/api-input";
import { limitAuthenticatedRequest } from "@/lib/authenticated-rate-limit";
import { prisma } from "@/lib/prisma";
import { recordOwnerWorkspaceAudit } from "@/lib/owner-workspace-audit";
import { gatePropertiesOwnerApi, noStoreJson } from "@/lib/properties-owner-gate";
import {
  PROPERTY_TICKET_ATTACHMENT_SELECT,
  PROPERTY_TICKET_PRIORITIES,
  PROPERTY_TICKET_STATUSES,
  serializePropertyTicket,
} from "@/lib/properties-tickets";

type Ctx = { params: Promise<{ ticketId: string }> };

export async function GET(req: Request, ctxParams: Ctx) {
  const gated = await gatePropertiesOwnerApi(req, "properties.read");
  if ("error" in gated) return gated.error;
  const { ctx } = gated;
  const { ticketId } = await ctxParams.params;

  const ticket = await prisma.propertyTicket.findFirst({
    where: { id: ticketId, ownerId: ctx.ownerId },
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
      replies: {
        orderBy: { createdAt: "asc" },
        select: { id: true, authorKind: true, body: true, createdAt: true },
      },
      attachments: {
        orderBy: { createdAt: "asc" },
        select: PROPERTY_TICKET_ATTACHMENT_SELECT,
      },
    },
  });

  if (!ticket) return noStoreJson({ error: "Ticket not found" }, { status: 404 });
  return noStoreJson({ ticket: serializePropertyTicket(ticket) });
}

export async function PATCH(req: Request, ctxParams: Ctx) {
  const gated = await gatePropertiesOwnerApi(req, "properties.write");
  if ("error" in gated) return gated.error;
  const { ctx } = gated;
  const { ticketId } = await ctxParams.params;

  const limited = await limitAuthenticatedRequest(req, "properties-ticket-patch", ctx.actorUserId, {
    perIp: 60,
    perUser: 40,
    windowMs: 60_000,
  });
  if (limited) return limited;

  const existing = await prisma.propertyTicket.findFirst({
    where: { id: ticketId, ownerId: ctx.ownerId },
    select: { id: true, status: true },
  });
  if (!existing) return noStoreJson({ error: "Ticket not found" }, { status: 404 });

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
    const data: {
      status?: (typeof PROPERTY_TICKET_STATUSES)[number];
      priority?: (typeof PROPERTY_TICKET_PRIORITIES)[number];
      resolvedAt?: Date | null;
      closedAt?: Date | null;
    } = {};

    if (body.status != null) {
      data.status = asEnum(body.status, "status", PROPERTY_TICKET_STATUSES);
      if (data.status === "RESOLVED") {
        data.resolvedAt = new Date();
        data.closedAt = null;
      } else if (data.status === "CLOSED") {
        data.closedAt = new Date();
        if (!existing.status || existing.status !== "RESOLVED") {
          data.resolvedAt = new Date();
        }
      } else if (data.status === "OPEN" || data.status === "IN_PROGRESS") {
        data.resolvedAt = null;
        data.closedAt = null;
      }
    }
    if (body.priority != null) {
      data.priority = asEnum(body.priority, "priority", PROPERTY_TICKET_PRIORITIES);
    }

    const ticket = await prisma.propertyTicket.update({
      where: { id: existing.id },
      data,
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
        replies: {
          orderBy: { createdAt: "asc" },
          select: { id: true, authorKind: true, body: true, createdAt: true },
        },
      },
    });

    void recordOwnerWorkspaceAudit(prisma, {
      ownerId: ctx.ownerId,
      actorUserId: ctx.actorUserId,
      action: "properties.ticket.updated",
      targetType: "propertyTicket",
      targetId: ticket.id,
      meta: { status: ticket.status, priority: ticket.priority },
    });

    return noStoreJson({ ticket: serializePropertyTicket(ticket) });
  } catch (error) {
    if (error instanceof InputValidationError) {
      return noStoreJson({ error: error.message }, { status: error.status });
    }
    throw error;
  }
}
