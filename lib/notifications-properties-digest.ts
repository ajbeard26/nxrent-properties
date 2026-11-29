import { prisma } from "@/lib/prisma";
import { propertyTicketPriorityLabel, propertyTicketStatusLabel } from "@/lib/properties-tickets";
import type { OwnerDigestRow } from "@/lib/notifications-owner-digest";

/** Live “needs attention” rows for Properties (open tickets). Not persisted. */
export async function buildPropertiesOwnerDigest(ownerId: string): Promise<OwnerDigestRow[]> {
  const tickets = await prisma.propertyTicket.findMany({
    where: {
      ownerId,
      status: { in: ["OPEN", "IN_PROGRESS"] },
    },
    orderBy: [{ priority: "desc" }, { updatedAt: "desc" }],
    take: 40,
    select: {
      id: true,
      subject: true,
      status: true,
      priority: true,
      propertyId: true,
      updatedAt: true,
      createdAt: true,
      property: { select: { name: true } },
      unit: { select: { name: true } },
      tenant: { select: { name: true } },
      _count: { select: { attachments: true } },
    },
  });

  return tickets.map((t) => {
    const where = [t.property.name, t.unit?.name, t.tenant?.name].filter(Boolean).join(" · ");
    const photos =
      t._count.attachments > 0
        ? ` · ${t._count.attachments} photo${t._count.attachments === 1 ? "" : "s"}`
        : "";
    return {
      id: `digest:property-ticket:${t.id}`,
      title: t.subject,
      body: `${propertyTicketStatusLabel(t.status)} · ${propertyTicketPriorityLabel(t.priority)}${where ? ` · ${where}` : ""}${photos}`,
      href: `/properties/${encodeURIComponent(t.propertyId)}?tab=tickets&ticket=${encodeURIComponent(t.id)}`,
      readAt: null,
      createdAt: t.updatedAt.toISOString(),
    };
  });
}
