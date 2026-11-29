import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isRateLimited } from "@/lib/rate-limit";
import { clientIpFromRequest } from "@/lib/client-ip";
import { requirePropertyPortalBrowserSession } from "@/lib/properties-portal-session";
import { savePropertyTicketPhoto } from "@/lib/property-ticket-attachments";
import { notifyOwnerPropertyTicketCreated } from "@/lib/properties-ticket-notify";

type Ctx = { params: Promise<{ ticketId: string }> };

export async function POST(req: Request, ctxParams: Ctx) {
  const ip = clientIpFromRequest(req);
  if (await isRateLimited(`prop-portal-photo:ip:${ip}`, 30, 60_000)) {
    return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  }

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
      status: true,
      subject: true,
      category: true,
      priority: true,
      propertyId: true,
      createdAt: true,
      property: { select: { name: true } },
      unit: { select: { name: true } },
      tenant: { select: { name: true } },
      _count: { select: { attachments: true } },
    },
  });
  if (!ticket) {
    return NextResponse.json({ error: "Ticket not found" }, { status: 404 });
  }
  if (ticket.status === "CLOSED") {
    return NextResponse.json({ error: "This ticket is closed." }, { status: 409 });
  }

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json({ error: "Expected multipart form data" }, { status: 400 });
  }

  const file = form.get("file");
  if (!file || !(file instanceof File)) {
    return NextResponse.json({ error: "file required" }, { status: 400 });
  }

  const mime = file.type || "";
  const buf = Buffer.from(await file.arrayBuffer());
  const saved = await savePropertyTicketPhoto({
    ownerId: session.ownerId,
    ticketId: ticket.id,
    uploadedBy: "TENANT",
    fileName: file.name || "photo",
    mimeType: mime,
    bytes: buf,
  });
  if ("error" in saved) {
    return NextResponse.json({ error: saved.error }, { status: saved.status });
  }

  // If this is the first photo on a brand-new ticket, refresh the owner notice with photo count.
  if (ticket._count.attachments === 0) {
    const ageMs = Date.now() - ticket.createdAt.getTime();
    if (ageMs < 5 * 60_000) {
      void notifyOwnerPropertyTicketCreated({
        ownerId: session.ownerId,
        ticketId: ticket.id,
        propertyId: ticket.propertyId,
        subject: ticket.subject,
        category: ticket.category,
        priority: ticket.priority,
        tenantName: ticket.tenant.name,
        unitName: ticket.unit?.name,
        propertyName: ticket.property.name,
        photoCount: 1,
      }).catch(() => {});
    }
  }

  return NextResponse.json({
    attachment: {
      id: saved.id,
      mimeType: saved.mimeType,
      fileName: saved.fileName,
      sizeBytes: saved.sizeBytes,
      uploadedBy: saved.uploadedBy,
      createdAt: saved.createdAt.toISOString(),
      url: `/api/p/tickets/${ticket.id}/attachments/${saved.id}`,
    },
  });
}
