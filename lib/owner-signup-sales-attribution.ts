import { prisma, prismaOwnerGrowthLead } from "@/lib/prisma";

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/**
 * When a salon owner signs up, mark matching public support tickets and growth leads as WON
 * and link them to the new owner workspace.
 */
export async function markPublicLeadWonForOwnerSignup(opts: {
  email: string;
  ownerId: string;
}): Promise<{ ticketsUpdated: number; growthLeadsUpdated: number }> {
  const email = normalizeEmail(opts.email);
  if (!email || !opts.ownerId) {
    return { ticketsUpdated: 0, growthLeadsUpdated: 0 };
  }

  const now = new Date();

  const tickets = await prisma.supportTicket.updateMany({
    where: {
      publicEmail: email,
      ownerId: null,
      tenantId: null,
      OR: [{ salesLeadStage: null }, { salesLeadStage: { notIn: ["WON", "LOST"] } }],
    },
    data: {
      ownerId: opts.ownerId,
      salesLeadStage: "WON",
      salesLeadUpdatedAt: now,
      status: "RESOLVED",
    },
  });

  let growthLeadsUpdated = 0;
  try {
    const growth = await prismaOwnerGrowthLead.updateMany({
      where: {
        email,
        convertedOwnerId: null,
        stage: { notIn: ["WON", "LOST"] },
      },
      data: {
        stage: "WON",
        convertedOwnerId: opts.ownerId,
      },
    });
    growthLeadsUpdated = growth.count;
  } catch {
    // Growth CRM table may be unavailable in some environments; tickets still update.
  }

  return { ticketsUpdated: tickets.count, growthLeadsUpdated };
}
