import "server-only";
import { prisma } from "@/lib/prisma";
import { notifyDualDelivery } from "@/lib/notify-dual-delivery";
import { sendOwnerProspectFollowUpReminderEmail } from "@/lib/email";

export async function sendWaitlistFollowUpReminders(now = new Date()) {
  const entries = await prisma.waitlistEntry.findMany({
    where: {
      followUpAt: { lte: now },
      followUpReminderSentAt: null,
      status: { in: ["WAITING", "CONTACTED"] },
      owner: { closureRequestedAt: null },
    },
    select: {
      id: true,
      ownerId: true,
      name: true,
      email: true,
      phone: true,
      notes: true,
      suitePreference: true,
      desiredStart: true,
      followUpAt: true,
      owner: {
        select: {
          email: true,
          name: true,
          salonName: true,
          userId: true,
        },
      },
    },
    orderBy: { followUpAt: "asc" },
    take: 100,
  });

  let sent = 0;
  let failed = 0;

  for (const entry of entries) {
    try {
      await notifyDualDelivery({
        userId: entry.owner.userId,
        ownerId: entry.ownerId,
        inApp: {
          title: "Prospect follow-up due",
          body: `Follow up with ${entry.name}.`,
          href: "/waitlist",
          kind: "owner_waitlist_followup",
        },
      });

      await sendOwnerProspectFollowUpReminderEmail({
        owner: entry.owner,
        entry,
        ownerId: entry.ownerId,
      });

      await prisma.waitlistEntry.update({
        where: { id: entry.id },
        data: { followUpReminderSentAt: now },
      });
      sent += 1;
    } catch (error) {
      failed += 1;
      console.error("waitlist follow-up reminder failed", entry.id, error);
    }
  }

  return { checked: entries.length, sent, failed };
}
