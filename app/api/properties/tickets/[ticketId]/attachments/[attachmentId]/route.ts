import { prisma } from "@/lib/prisma";
import { gatePropertiesOwnerApi, noStoreJson } from "@/lib/properties-owner-gate";
import { readPropertyTicketPhotoBytes } from "@/lib/property-ticket-attachments";

type Ctx = { params: Promise<{ ticketId: string; attachmentId: string }> };

export async function GET(req: Request, ctxParams: Ctx) {
  const gated = await gatePropertiesOwnerApi(req, "properties.read");
  if ("error" in gated) return gated.error;
  const { ctx } = gated;
  const { ticketId, attachmentId } = await ctxParams.params;

  const ticket = await prisma.propertyTicket.findFirst({
    where: { id: ticketId, ownerId: ctx.ownerId },
    select: { id: true },
  });
  if (!ticket) return noStoreJson({ error: "Not found" }, { status: 404 });

  const att = await prisma.propertyTicketAttachment.findFirst({
    where: { id: attachmentId, ticketId: ticket.id },
    select: { id: true, mimeType: true, fileName: true },
  });
  if (!att) return noStoreJson({ error: "Not found" }, { status: 404 });

  const body = await readPropertyTicketPhotoBytes({
    ownerId: ctx.ownerId,
    ticketId: ticket.id,
    attachmentId: att.id,
    mimeType: att.mimeType,
  });
  if (!body) return noStoreJson({ error: "File unavailable" }, { status: 404 });

  const asciiName = att.fileName.replace(/[^\x20-\x7e]/g, "_");
  return new Response(Uint8Array.from(body), {
    headers: {
      "Content-Type": att.mimeType,
      "Content-Disposition": `inline; filename="${asciiName.replace(/"/g, "")}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
