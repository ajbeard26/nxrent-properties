import { prisma } from "@/lib/prisma";
import { sendPropertyNoticeEmailRow } from "@/lib/properties-notices";

/** Claim-and-send queued Properties notice emails. Skips/pauses when module is disabled. */
export async function flushPropertyNoticeEmails() {
  const rows = await prisma.propertyNoticeEmail.findMany({
    where: { status: "QUEUED" },
    orderBy: { createdAt: "asc" },
    take: 40,
    select: {
      id: true,
      ownerId: true,
      owner: { select: { propertiesModuleEnabled: true } },
    },
  });

  let sent = 0;
  let failed = 0;
  let paused = 0;
  let skipped = 0;

  for (const row of rows) {
    if (!row.owner.propertiesModuleEnabled) {
      await prisma.propertyNoticeEmail.updateMany({
        where: { id: row.id, status: "QUEUED" },
        data: { status: "PAUSED", pausedAt: new Date(), lastError: "Properties module disabled" },
      });
      paused += 1;
      continue;
    }

    const claim = await prisma.propertyNoticeEmail.updateMany({
      where: { id: row.id, status: "QUEUED" },
      data: { status: "SENDING" },
    });
    if (claim.count !== 1) {
      skipped += 1;
      continue;
    }

    const result = await sendPropertyNoticeEmailRow(row.id);
    if (result === "sent") sent += 1;
    else if (result === "failed") failed += 1;
    else skipped += 1;
  }

  return { scanned: rows.length, sent, failed, paused, skipped };
}
