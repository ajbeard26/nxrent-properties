import "server-only";
import { prisma } from "@/lib/prisma";
import { notifyDualDelivery } from "@/lib/notify-dual-delivery";
import {
  sendOwnerNewProspectEmail,
  sendProspectAutoReplyEmail,
} from "@/lib/email";

async function notifyProspectSubmitted(ownerId: string, entryId: string) {
  const [owner, entry] = await Promise.all([
    prisma.salonOwner.findUnique({
      where: { id: ownerId },
      select: {
        email: true,
        name: true,
        salonName: true,
        userId: true,
        prospectOwnerAlertsEnabled: true,
        prospectAutoReplyEnabled: true,
        prospectAutoReplySubject: true,
        prospectAutoReplyBody: true,
      },
    }),
    prisma.waitlistEntry.findUnique({
      where: { id: entryId },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        notes: true,
        suitePreference: true,
        desiredStart: true,
      },
    }),
  ]);

  if (!owner || !entry) return;

  if (owner.prospectOwnerAlertsEnabled) {
    await notifyDualDelivery({
      userId: owner.userId,
      ownerId,
      inApp: {
        title: "New prospect application",
        body: `${entry.name} applied through your public page.`,
        href: "/waitlist",
        kind: "owner_waitlist_prospect",
      },
    });
    await sendOwnerNewProspectEmail({
      owner,
      entry,
      href: "/waitlist",
      ownerId,
    });
  }

  if (owner.prospectAutoReplyEnabled && entry.email) {
    await sendProspectAutoReplyEmail({
      owner,
      entry,
      ownerId,
    });
  }
}

export function notifyProspectSubmittedSoon(ownerId: string, entryId: string) {
  void notifyProspectSubmitted(ownerId, entryId).catch((error) => {
    console.error("prospect notification failed", error);
  });
}
