import { NextResponse } from "next/server";
import {
  asEnum,
  asTrimmedString,
  InputValidationError,
  readJsonObject,
} from "@/lib/api-input";
import { prisma } from "@/lib/prisma";
import { isRateLimited } from "@/lib/rate-limit";
import { clientIpFromRequest } from "@/lib/client-ip";
import { requirePropertyPortalBrowserSession } from "@/lib/properties-portal-session";
import { notifyOwnerPropertyTicketCreated } from "@/lib/properties-ticket-notify";
import {
  PROPERTY_TICKET_ATTACHMENT_SELECT,
  PROPERTY_TICKET_CATEGORIES,
  PROPERTY_TICKET_PRIORITIES,
  serializePropertyTicket,
} from "@/lib/properties-tickets";
import { tenantHasLeaseAccess } from "@/lib/properties-tenant-auth";

export async function GET() {
  const session = await requirePropertyPortalBrowserSession();
  if ("error" in session) {
    return NextResponse.json({ error: session.error }, { status: session.status });
  }

  const tickets = await prisma.propertyTicket.findMany({
    where: { ownerId: session.ownerId, tenantId: session.tenantId },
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
      property: { select: { id: true, name: true } },
      attachments: {
        orderBy: { createdAt: "asc" },
        select: PROPERTY_TICKET_ATTACHMENT_SELECT,
      },
      _count: { select: { replies: true, attachments: true } },
    },
  });

  return NextResponse.json({
    tickets: tickets.map((t) =>
      serializePropertyTicket(t, {
        attachmentUrlBase: `/api/p/tickets/${t.id}/attachments`,
      }),
    ),
  });
}

export async function POST(req: Request) {
  const ip = clientIpFromRequest(req);
  if (await isRateLimited(`prop-portal-ticket:ip:${ip}`, 20, 60 * 60_000)) {
    return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  }

  const session = await requirePropertyPortalBrowserSession();
  if ("error" in session) {
    return NextResponse.json({ error: session.error }, { status: session.status });
  }

  let body: Record<string, unknown>;
  try {
    body = await readJsonObject(req);
  } catch (error) {
    if (error instanceof InputValidationError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  try {
    const leaseId = asTrimmedString(body.leaseId, "leaseId", { min: 1, max: 80 });
    const subject = asTrimmedString(body.subject, "subject", { min: 1, max: 200 });
    const message = asTrimmedString(body.body, "body", { min: 1, max: 8000 });
    const category = asEnum(body.category, "category", PROPERTY_TICKET_CATEGORIES, "MAINTENANCE");
    const priority = asEnum(body.priority, "priority", PROPERTY_TICKET_PRIORITIES, "NORMAL");

    const allowed = await tenantHasLeaseAccess({
      ownerId: session.ownerId,
      tenantId: session.tenantId,
      leaseId,
    });
    if (!allowed) {
      return NextResponse.json({ error: "Lease not found" }, { status: 404 });
    }

    const lease = await prisma.propertyLease.findFirst({
      where: { id: leaseId, ownerId: session.ownerId, archivedAt: null },
      select: {
        id: true,
        propertyId: true,
        unitId: true,
        property: { select: { name: true } },
        unit: { select: { name: true } },
      },
    });
    if (!lease) {
      return NextResponse.json({ error: "Lease not found" }, { status: 404 });
    }

    const tenant = await prisma.propertyTenant.findFirst({
      where: { id: session.tenantId },
      select: { name: true },
    });

    const ticket = await prisma.propertyTicket.create({
      data: {
        ownerId: session.ownerId,
        propertyId: lease.propertyId,
        unitId: lease.unitId,
        leaseId: lease.id,
        tenantId: session.tenantId,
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
        property: { select: { id: true, name: true } },
        attachments: { select: PROPERTY_TICKET_ATTACHMENT_SELECT },
        _count: { select: { replies: true, attachments: true } },
      },
    });

    void notifyOwnerPropertyTicketCreated({
      ownerId: session.ownerId,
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

    return NextResponse.json(
      {
        ticket: serializePropertyTicket(ticket, {
          attachmentUrlBase: `/api/p/tickets/${ticket.id}/attachments`,
        }),
      },
      { status: 201 },
    );
  } catch (error) {
    if (error instanceof InputValidationError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    throw error;
  }
}
