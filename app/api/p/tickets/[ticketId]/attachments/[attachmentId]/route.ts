import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requirePropertyPortalBrowserSession } from "@/lib/properties-portal-session";
import { readPropertyTicketPhotoBytes } from "@/lib/property-ticket-attachments";

type Ctx = { params: Promise<{ ticketId: string; attachmentId: string }> };

export async function GET(_req: Request, ctxParams: Ctx) {
  const session = await requirePropertyPortalBrowserSession();
  if ("error" in session) {
    return NextResponse.json({ error: session.error }, { status: session.status });
  }
  const { ticketId, attachmentId } = await ctxParams.params;

  const ticket = await prisma.propertyTicket.findFirst({
    where: {
      id: ticketId,
      ownerId: session.ownerId,
      tenantId: session.tenantId,
    },
    select: { id: true },
  });
  if (!ticket) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const att = await prisma.propertyTicketAttachment.findFirst({
    where: { id: attachmentId, ticketId: ticket.id },
    select: { id: true, mimeType: true, fileName: true },
  });
  if (!att) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const body = await readPropertyTicketPhotoBytes({
    ownerId: session.ownerId,
    ticketId: ticket.id,
    attachmentId: att.id,
    mimeType: att.mimeType,
  });
  if (!body) {
    return NextResponse.json({ error: "File unavailable" }, { status: 404 });
  }

  const asciiName = att.fileName.replace(/[^\x20-\x7e]/g, "_");
  return new Response(Uint8Array.from(body), {
    headers: {
      "Content-Type": att.mimeType,
      "Content-Disposition": `inline; filename="${asciiName.replace(/"/g, "")}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
