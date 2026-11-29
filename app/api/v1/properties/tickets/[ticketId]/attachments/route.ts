import { prisma } from "@/lib/prisma";
import { savePropertyTicketPhoto } from "@/lib/property-ticket-attachments";
import {
  privateNoStoreJson,
  rateLimitPropertyTenantApi,
  requirePropertyTenantAuth,
} from "@/lib/properties-tenant-api";

type Ctx = { params: Promise<{ ticketId: string }> };

export async function POST(req: Request, ctxParams: Ctx) {
  const limited = await rateLimitPropertyTenantApi(req, "ticket-photo", {
    perIp: 30,
    windowMs: 60_000,
  });
  if (limited) return limited;

  const auth = await requirePropertyTenantAuth(req);
  if ("error" in auth) return auth.error;
  const { ticketId } = await ctxParams.params;

  const ticket = await prisma.propertyTicket.findFirst({
    where: {
      id: ticketId,
      ownerId: auth.ownerId,
      tenantId: auth.tenant.tenantId,
    },
    select: { id: true, status: true },
  });
  if (!ticket) {
    return privateNoStoreJson({ error: "Ticket not found" }, { status: 404 });
  }
  if (ticket.status === "CLOSED") {
    return privateNoStoreJson({ error: "This ticket is closed." }, { status: 409 });
  }

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return privateNoStoreJson({ error: "Expected multipart form data" }, { status: 400 });
  }

  const file = form.get("file");
  if (!file || !(file instanceof File)) {
    return privateNoStoreJson({ error: "file required" }, { status: 400 });
  }

  const saved = await savePropertyTicketPhoto({
    ownerId: auth.ownerId,
    ticketId: ticket.id,
    uploadedBy: "TENANT",
    fileName: file.name || "photo",
    mimeType: file.type || "",
    bytes: Buffer.from(await file.arrayBuffer()),
  });
  if ("error" in saved) {
    return privateNoStoreJson({ error: saved.error }, { status: saved.status });
  }

  return privateNoStoreJson({
    attachment: {
      id: saved.id,
      mimeType: saved.mimeType,
      fileName: saved.fileName,
      sizeBytes: saved.sizeBytes,
      uploadedBy: saved.uploadedBy,
      createdAt: saved.createdAt.toISOString(),
      url: `/api/v1/properties/tickets/${ticket.id}/attachments/${saved.id}`,
    },
  });
}
