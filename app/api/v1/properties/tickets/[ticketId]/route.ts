import { prisma } from "@/lib/prisma";
import { serializePropertyTicket } from "@/lib/properties-tickets";
import {
  privateNoStoreJson,
  rateLimitPropertyTenantApi,
  requirePropertyTenantAuth,
} from "@/lib/properties-tenant-api";

type Ctx = { params: Promise<{ ticketId: string }> };

export async function GET(req: Request, ctxParams: Ctx) {
  const limited = await rateLimitPropertyTenantApi(req, "ticket-get", {
    perIp: 120,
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

  if (!ticket) {
    return privateNoStoreJson({ error: "Ticket not found" }, { status: 404 });
  }

  return privateNoStoreJson({ ticket: serializePropertyTicket(ticket) });
}
