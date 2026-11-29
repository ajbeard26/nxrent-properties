import { NextResponse } from "next/server";
import { assertTenantPortalApi, gateOwnerOrTeamWorkspace } from "@/lib/owner-workspace-gate";
import { getOwnerAccessContext, hasOwnerPermission } from "@/lib/owner-permissions";
import { prisma } from "@/lib/prisma";
import { getSessionUserLite } from "@/lib/session";

export async function authorizeSupportTicket(req: Request, ticketId: string, write = false) {
  const user = await getSessionUserLite();
  if (!user) return { response: NextResponse.json({ error: "Not logged in" }, { status: 401 }) };

  const ticket = await prisma.supportTicket.findUnique({
    where: { id: ticketId },
    select: { id: true, ownerId: true, tenantId: true, status: true },
  });
  if (!ticket) return { response: NextResponse.json({ error: "Ticket not found" }, { status: 404 }) };

  if (user.role === "ADMIN") return { user, ticket };

  if (user.role === "TENANT" && user.tenant) {
    const lock = await assertTenantPortalApi(req, user);
    if (lock) return { response: lock };
    if (ticket.tenantId !== user.tenant.id) {
      return { response: NextResponse.json({ error: "Permission denied" }, { status: 403 }) };
    }
    return { user, ticket };
  }

  if (user.role === "OWNER") {
    const gate = await gateOwnerOrTeamWorkspace(req, user);
    if (gate) return { response: gate };
    const ownerCtx = await getOwnerAccessContext(user);
    const permission = write ? "settings.write" : "settings.read";
    if (!ownerCtx || !hasOwnerPermission(ownerCtx, permission) || ticket.ownerId !== ownerCtx.ownerId) {
      return { response: NextResponse.json({ error: "Permission denied" }, { status: 403 }) };
    }
    return { user, ticket };
  }

  return { response: NextResponse.json({ error: "Permission denied" }, { status: 403 }) };
}
