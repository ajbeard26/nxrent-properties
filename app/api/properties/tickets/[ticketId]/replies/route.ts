import {
  asTrimmedString,
  InputValidationError,
  readJsonObject,
} from "@/lib/api-input";
import { limitAuthenticatedRequest } from "@/lib/authenticated-rate-limit";
import { prisma } from "@/lib/prisma";
import { recordOwnerWorkspaceAudit } from "@/lib/owner-workspace-audit";
import { gatePropertiesOwnerApi, noStoreJson } from "@/lib/properties-owner-gate";
import { serializePropertyTicket } from "@/lib/properties-tickets";

type Ctx = { params: Promise<{ ticketId: string }> };

export async function POST(req: Request, ctxParams: Ctx) {
  const gated = await gatePropertiesOwnerApi(req, "properties.write");
  if ("error" in gated) return gated.error;
  const { ctx } = gated;
  const { ticketId } = await ctxParams.params;

  const limited = await limitAuthenticatedRequest(req, "properties-ticket-reply", ctx.actorUserId, {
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
    const message = asTrimmedString(body.body, "body", { min: 1, max: 8000 });
    const markInProgress = body.markInProgress !== false;

    await prisma.propertyTicketReply.create({
      data: {
        ticketId: existing.id,
        authorKind: "OWNER",
        authorUserId: ctx.actorUserId,
        body: message,
      },
    });

    if (markInProgress && (existing.status === "OPEN" || existing.status === "RESOLVED")) {
      await prisma.propertyTicket.update({
        where: { id: existing.id },
        data: {
          status: "IN_PROGRESS",
          resolvedAt: null,
          closedAt: null,
        },
      });
    } else {
      await prisma.propertyTicket.update({
        where: { id: existing.id },
        data: { updatedAt: new Date() },
      });
    }

    const ticket = await prisma.propertyTicket.findFirst({
      where: { id: existing.id },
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
      action: "properties.ticket.replied",
      targetType: "propertyTicket",
      targetId: existing.id,
    });

    return noStoreJson({ ticket: ticket ? serializePropertyTicket(ticket) : null });
  } catch (error) {
    if (error instanceof InputValidationError) {
      return noStoreJson({ error: error.message }, { status: error.status });
    }
    throw error;
  }
}
