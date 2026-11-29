import { prisma } from "@/lib/prisma";
import { sendWelcomePacketToTenant } from "@/lib/welcome-packet";

export async function sendDueWelcomePackets(now = new Date()) {
  const tenants = await prisma.tenant.findMany({
    where: {
      status: "ACTIVE",
      email: { not: null },
      moveInDate: { lte: now },
      welcomePacketSentAt: null,
      location: { owner: { welcomePacketEnabled: true, closureRequestedAt: null } },
    },
    select: { id: true },
    take: 100,
  });

  let sent = 0;
  let failed = 0;
  for (const tenant of tenants) {
    const result = await sendWelcomePacketToTenant({ tenantId: tenant.id, now });
    if (result.skipped) continue;
    if (result.ok) sent += 1;
    else {
      failed += 1;
      console.error("[welcome-packets] failed", tenant.id, result.error);
    }
  }

  return { checked: tenants.length, sent, failed };
}
