import {
  asTrimmedString,
  InputValidationError,
  readJsonObject,
} from "@/lib/api-input";
import { prisma } from "@/lib/prisma";
import { serializePropertyTicket } from "@/lib/properties-tickets";
import {
  privateNoStoreJson,
  rateLimitPropertyTenantApi,
  requirePropertyTenantAuth,
} from "@/lib/properties-tenant-api";

type Ctx = { params: Promise<{ ticketId: string }> };

export async function POST(req: Request, ctxParams: Ctx) {
  const limited = await rateLimitPropertyTenantApi(req, "ticket-reply", {
    perIp: 40,
    windowMs: 60 * 60_000,
  });
  if (limited) return limited;

  const auth = await requirePropertyTenantAuth(req);
  if ("error" in auth) return auth.error;
  const { ticketId } = await ctxParams.params;

  let body: Record<string, unknown>;
  try {
    body = await readJsonObject(req);
  } catch (error) {
    if (error instanceof InputValidationError) {
      return privateNoStoreJson({ error: error.message }, { status: error.status });
    }
    return privateNoStoreJson({ error: "Invalid request body" }, { status: 400 });
  }

  try {
    const message = asTrimmedString(body.body, "body", { min: 1, max: 8000 });

    const existing = await prisma.propertyTicket.findFirst({
      where: {
        id: ticketId,
        ownerId: auth.ownerId,
        tenantId: auth.tenant.tenantId,
      },
      select: { id: true, status: true },
    });
    if (!existing) {
      return privateNoStoreJson({ error: "Ticket not found" }, { status: 404 });
    }
    if (existing.status === "CLOSED") {
      return privateNoStoreJson(
        { error: "This ticket is closed.", code: "TICKET_CLOSED" },
        { status: 409 },
      );
    }

    await prisma.propertyTicketReply.create({
      data: {
        ticketId: existing.id,
        authorKind: "TENANT",
        body: message,
      },
    });

    if (existing.status === "RESOLVED") {
      await prisma.propertyTicket.update({
        where: { id: existing.id },
        data: { status: "OPEN", resolvedAt: null },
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
        replies: {
          orderBy: { createdAt: "asc" },
          select: { id: true, authorKind: true, body: true, createdAt: true },
        },
      },
    });

    return privateNoStoreJson({ ticket: ticket ? serializePropertyTicket(ticket) : null });
  } catch (error) {
    if (error instanceof InputValidationError) {
      return privateNoStoreJson({ error: error.message }, { status: error.status });
    }
    throw error;
  }
}
