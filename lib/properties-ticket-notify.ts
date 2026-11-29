import "server-only";

import { prisma } from "@/lib/prisma";
import { notifyDualDelivery } from "@/lib/notify-dual-delivery";
import { propertyTicketCategoryLabel, propertyTicketPriorityLabel } from "@/lib/properties-tickets";
import { propertiesPortalHref } from "@/lib/site-urls";

/** In-app + email to the workspace owner when a property ticket is opened. */
export async function notifyOwnerPropertyTicketCreated(input: {
  ownerId: string;
  ticketId: string;
  propertyId: string;
  subject: string;
  category: string;
  priority: string;
  tenantName?: string | null;
  unitName?: string | null;
  propertyName?: string | null;
  photoCount?: number;
}): Promise<void> {
  const owner = await prisma.salonOwner.findUnique({
    where: { id: input.ownerId },
    select: {
      id: true,
      userId: true,
      email: true,
      name: true,
      salonName: true,
    },
  });
  if (!owner?.userId) return;

  const who = input.tenantName?.trim() || "A tenant";
  const whereBits = [input.propertyName?.trim(), input.unitName?.trim()].filter(Boolean);
  const where = whereBits.length ? whereBits.join(" · ") : "your property";
  const photoNote =
    input.photoCount && input.photoCount > 0
      ? ` · ${input.photoCount} photo${input.photoCount === 1 ? "" : "s"}`
      : "";
  const path = `/properties/${encodeURIComponent(input.propertyId)}`;
  const href = propertiesPortalHref(path);
  const body = `${who} submitted “${input.subject}” (${propertyTicketCategoryLabel(input.category)}, ${propertyTicketPriorityLabel(input.priority)})${photoNote} at ${where}.`;

  await notifyDualDelivery({
    userId: owner.userId,
    ownerId: owner.id,
    email: owner.email,
    name: owner.name || owner.salonName,
    inApp: {
      title: "New property ticket",
      body,
      href: path,
      kind: "property_ticket",
      eventType: "maintenance.new_request",
    },
    mail: {
      subject: `New property ticket: ${input.subject}`,
      type: "property_ticket_created",
      body,
      ctaLabel: "Open property tickets",
      ctaHref: href,
      eventType: "maintenance.new_request",
    },
  });
}
