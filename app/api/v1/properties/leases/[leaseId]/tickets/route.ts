import {
  asEnum,
  asTrimmedString,
  InputValidationError,
  readJsonObject,
} from "@/lib/api-input";
import { prisma } from "@/lib/prisma";
import {
  PROPERTY_TICKET_ATTACHMENT_SELECT,
  PROPERTY_TICKET_CATEGORIES,
  PROPERTY_TICKET_PRIORITIES,
  serializePropertyTicket,
} from "@/lib/properties-tickets";
import { notifyOwnerPropertyTicketCreated } from "@/lib/properties-ticket-notify";
import { tenantHasLeaseAccess } from "@/lib/properties-tenant-auth";
import {
  privateNoStoreJson,
  rateLimitPropertyTenantApi,
  requirePropertyTenantAuth,
} from "@/lib/properties-tenant-api";

type Ctx = { params: Promise<{ leaseId: string }> };

export async function GET(req: Request, ctxParams: Ctx) {
  const limited = await rateLimitPropertyTenantApi(req, "lease-tickets-list", {
    perIp: 120,
    windowMs: 60_000,
  });
  if (limited) return limited;

  const auth = await requirePropertyTenantAuth(req);
  if ("error" in auth) return auth.error;
  const { leaseId } = await ctxParams.params;

  const allowed = await tenantHasLeaseAccess({
    ownerId: auth.ownerId,
    tenantId: auth.tenant.tenantId,
    leaseId,
  });
  if (!allowed) {
    return privateNoStoreJson({ error: "Lease not found" }, { status: 404 });
  }

  const tickets = await prisma.propertyTicket.findMany({
    where: {
      ownerId: auth.ownerId,
      leaseId,
      tenantId: auth.tenant.tenantId,
    },
    orderBy: { createdAt: "desc" },
    take: 50,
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
      unit: { select: { id: true, name: true } },
      attachments: {
        orderBy: { createdAt: "asc" },
        select: PROPERTY_TICKET_ATTACHMENT_SELECT,
      },
      _count: { select: { replies: true, attachments: true } },
    },
  });

  return privateNoStoreJson({
    tickets: tickets.map((t) =>
      serializePropertyTicket(t, {
        attachmentUrlBase: `/api/v1/properties/tickets/${t.id}/attachments`,
      }),
    ),
  });
}

export async function POST(req: Request, ctxParams: Ctx) {
  const limited = await rateLimitPropertyTenantApi(req, "lease-tickets-create", {
    perIp: 20,
    windowMs: 60 * 60_000,
  });
  if (limited) return limited;

  const auth = await requirePropertyTenantAuth(req);
  if ("error" in auth) return auth.error;
  const { leaseId } = await ctxParams.params;

  const allowed = await tenantHasLeaseAccess({
    ownerId: auth.ownerId,
    tenantId: auth.tenant.tenantId,
    leaseId,
  });
  if (!allowed) {
    return privateNoStoreJson({ error: "Lease not found" }, { status: 404 });
  }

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
    const subject = asTrimmedString(body.subject, "subject", { min: 1, max: 200 });
    const message = asTrimmedString(body.body, "body", { min: 1, max: 8000 });
    const category = asEnum(body.category, "category", PROPERTY_TICKET_CATEGORIES, "MAINTENANCE");
    const priority = asEnum(body.priority, "priority", PROPERTY_TICKET_PRIORITIES, "NORMAL");

    const lease = await prisma.propertyLease.findFirst({
      where: { id: leaseId, ownerId: auth.ownerId, archivedAt: null },
      select: {
        id: true,
        propertyId: true,
        unitId: true,
        property: { select: { name: true } },
        unit: { select: { name: true } },
      },
    });
    if (!lease) {
      return privateNoStoreJson({ error: "Lease not found" }, { status: 404 });
    }

    const tenant = await prisma.propertyTenant.findFirst({
      where: { id: auth.tenant.tenantId },
      select: { name: true },
    });

    const ticket = await prisma.propertyTicket.create({
      data: {
        ownerId: auth.ownerId,
        propertyId: lease.propertyId,
        unitId: lease.unitId,
        leaseId: lease.id,
        tenantId: auth.tenant.tenantId,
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
        unit: { select: { id: true, name: true } },
        attachments: { select: PROPERTY_TICKET_ATTACHMENT_SELECT },
        _count: { select: { replies: true, attachments: true } },
      },
    });

    void notifyOwnerPropertyTicketCreated({
      ownerId: auth.ownerId,
      ticketId: ticket.id,
      propertyId: ticket.propertyId,
      subject: ticket.subject,
      category: ticket.category,
      priority: ticket.priority,
      tenantName: tenant?.name,
      unitName: lease.unit?.name,
      propertyName: lease.property.name,
      photoCount: 0,
    }).catch(() => {});

    return privateNoStoreJson(
      {
        ticket: serializePropertyTicket(ticket, {
          attachmentUrlBase: `/api/v1/properties/tickets/${ticket.id}/attachments`,
        }),
      },
      { status: 201 },
    );
  } catch (error) {
    if (error instanceof InputValidationError) {
      return privateNoStoreJson({ error: error.message }, { status: error.status });
    }
    throw error;
  }
}
