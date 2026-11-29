import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requirePropertyPortalBrowserSession } from "@/lib/properties-portal-session";
import {
  PROPERTY_TICKET_ATTACHMENT_SELECT,
  serializePropertyTicket,
} from "@/lib/properties-tickets";

type Ctx = { params: Promise<{ ticketId: string }> };

export async function GET(_req: Request, ctxParams: Ctx) {
  const session = await requirePropertyPortalBrowserSession();
  if ("error" in session) {
    return NextResponse.json({ error: session.error }, { status: session.status });
  }
  const { ticketId } = await ctxParams.params;

  const ticket = await prisma.propertyTicket.findFirst({
    where: {
      id: ticketId,
      ownerId: session.ownerId,
      tenantId: session.tenantId,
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

  if (!ticket) {
    return NextResponse.json({ error: "Ticket not found" }, { status: 404 });
  }

  return NextResponse.json({
    ticket: serializePropertyTicket(ticket, {
      attachmentUrlBase: `/api/p/tickets/${ticket.id}/attachments`,
    }),
  });
}
