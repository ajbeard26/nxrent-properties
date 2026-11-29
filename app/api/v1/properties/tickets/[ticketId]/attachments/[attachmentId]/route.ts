import { prisma } from "@/lib/prisma";
import { readPropertyTicketPhotoBytes } from "@/lib/property-ticket-attachments";
import {
  privateNoStoreJson,
  rateLimitPropertyTenantApi,
  requirePropertyTenantAuth,
} from "@/lib/properties-tenant-api";

type Ctx = { params: Promise<{ ticketId: string; attachmentId: string }> };

export async function GET(req: Request, ctxParams: Ctx) {
  const limited = await rateLimitPropertyTenantApi(req, "ticket-photo-get", {
    perIp: 120,
    windowMs: 60_000,
  });
  if (limited) return limited;

  const auth = await requirePropertyTenantAuth(req);
  if ("error" in auth) return auth.error;
  const { ticketId, attachmentId } = await ctxParams.params;

  const ticket = await prisma.propertyTicket.findFirst({
    where: {
      id: ticketId,
      ownerId: auth.ownerId,
      tenantId: auth.tenant.tenantId,
    },
    select: { id: true },
  });
  if (!ticket) {
    return privateNoStoreJson({ error: "Not found" }, { status: 404 });
  }

  const att = await prisma.propertyTicketAttachment.findFirst({
    where: { id: attachmentId, ticketId: ticket.id },
    select: { id: true, mimeType: true, fileName: true },
  });
  if (!att) {
    return privateNoStoreJson({ error: "Not found" }, { status: 404 });
  }

  const body = await readPropertyTicketPhotoBytes({
    ownerId: auth.ownerId,
    ticketId: ticket.id,
    attachmentId: att.id,
    mimeType: att.mimeType,
  });
  if (!body) {
    return privateNoStoreJson({ error: "File unavailable" }, { status: 404 });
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
