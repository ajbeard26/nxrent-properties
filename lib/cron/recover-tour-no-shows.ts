import "server-only";
import { prisma } from "@/lib/prisma";
import { sendTourNoShowRecovery } from "@/lib/tour-no-show-recovery";

const NO_SHOW_GRACE_MS = 2 * 60 * 60 * 1000;

export async function recoverTourNoShows(now = new Date()) {
  const cutoff = new Date(now.getTime() - NO_SHOW_GRACE_MS);
  const entries = await prisma.waitlistEntry.findMany({
    where: {
      tourAt: { lt: cutoff },
      OR: [{ tourStatus: null }, { tourStatus: "SCHEDULED" }],
      tourRecoverySentAt: null,
      status: { in: ["WAITING", "CONTACTED"] },
      owner: { closureRequestedAt: null, tourNoShowRecoveryEnabled: true },
    },
    select: { id: true, ownerId: true },
    orderBy: { tourAt: "asc" },
    take: 100,
  });
  let recovered = 0;
  let failed = 0;
  for (const entry of entries) {
    try {
      const result = await sendTourNoShowRecovery(entry.id, entry.ownerId);
      if (result.ok) recovered += 1;
      else failed += 1;
    } catch (error) {
      failed += 1;
      console.error("tour no-show recovery failed", entry.id, error);
    }
  }
  return { checked: entries.length, recovered, failed };
}
