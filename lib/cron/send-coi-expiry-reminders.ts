import { prisma } from "@/lib/prisma";
import {
  sendVaultDocExpiryOwnerAlertEmail,
  sendVaultDocExpiryTenantReminderEmail,
  type VaultExpiryKind,
} from "@/lib/email";
import { createInAppNotificationAndPush } from "@/lib/notify-user-mobile";
import { canUseCoiAutomation } from "@/lib/plans";
import { coiUpcomingWindow } from "@/lib/coi-reminder-window";
import { calendarDaysUntilInZone } from "@/lib/zoned-time";

const CATEGORIES: { docCategory: "INSURANCE" | "LICENSE" | "CE"; kind: VaultExpiryKind; ownerTitle: string }[] = [
  { docCategory: "INSURANCE", kind: "insurance", ownerTitle: "Insurance expired" },
  { docCategory: "LICENSE", kind: "license", ownerTitle: "License expired" },
  { docCategory: "CE", kind: "ce", ownerTitle: "CE hours expired" },
];

function daysUntil(iso: Date, timeZone: string | null | undefined): number {
  return calendarDaysUntilInZone(iso, new Date(), timeZone);
}

async function alreadySent(type: string, docId: string): Promise<boolean> {
  const row = await prisma.emailLog.findFirst({
    where: {
      type,
      subject: { contains: docId },
      status: "sent",
      createdAt: { gte: new Date(Date.now() - 45 * 24 * 60 * 60 * 1000) },
    },
    select: { id: true },
  });
  return Boolean(row);
}

/** Email owners and renters when COI, professional-license, or CE vault docs expire or approach expiry. */
export async function sendCoiExpiryReminders(): Promise<{ sent: number; skipped: number }> {
  const docs = await prisma.tenantDocument.findMany({
    where: {
      docCategory: { in: CATEGORIES.map((c) => c.docCategory) },
      expiresAt: { not: null },
    },
    select: {
      id: true,
      expiresAt: true,
      label: true,
      fileName: true,
      docCategory: true,
      tenant: {
        select: {
          id: true,
          name: true,
          email: true,
          userId: true,
          location: {
            select: {
              ownerId: true,
              owner: {
                select: {
                  id: true,
                  email: true,
                  userId: true,
                  salonName: true,
                  name: true,
                  selectedPlan: true,
                  closureRequestedAt: true,
                  timeZone: true,
                },
              },
            },
          },
        },
      },
    },
    take: 5000,
  });

  let sent = 0;
  let skipped = 0;

  for (const doc of docs) {
    const expiresAt = doc.expiresAt;
    if (!expiresAt) continue;
    const category = CATEGORIES.find((c) => c.docCategory === doc.docCategory);
    if (!category) {
      skipped += 1;
      continue;
    }
    const owner = doc.tenant.location.owner;
    if (owner.closureRequestedAt) {
      skipped += 1;
      continue;
    }
    if (!canUseCoiAutomation(owner.selectedPlan)) {
      skipped += 1;
      continue;
    }

    const days = daysUntil(expiresAt, owner.timeZone);
    const salonName = owner.salonName?.trim() || owner.name?.trim() || "your salon";
    const docLabel = doc.label?.trim() || doc.fileName;
    const typePrefix = category.kind === "insurance" ? "coi" : category.kind;

    if (days < 0) {
      const type = `${typePrefix}_expired`;
      if (await alreadySent(type, doc.id)) {
        skipped += 1;
        continue;
      }
      if (doc.tenant.email?.trim()) {
        await sendVaultDocExpiryTenantReminderEmail({
          kind: category.kind,
          to: doc.tenant.email.trim(),
          tenantName: doc.tenant.name,
          salonName,
          docLabel,
          expiresAt,
          expired: true,
          ownerId: owner.id,
          docId: doc.id,
        });
      }
      if (owner.email?.trim()) {
        await sendVaultDocExpiryOwnerAlertEmail({
          kind: category.kind,
          to: owner.email.trim(),
          tenantName: doc.tenant.name,
          docLabel,
          expiresAt,
          expired: true,
          ownerId: owner.id,
          docId: doc.id,
        });
      }
      if (owner.userId) {
        void createInAppNotificationAndPush(owner.userId, {
          title: category.ownerTitle,
          body: `${doc.tenant.name} — ${docLabel} expired ${expiresAt.toLocaleDateString()}.`,
          href: `/tenants?tenant=${encodeURIComponent(doc.tenant.id)}`,
          tenantId: doc.tenant.id,
          kind: type,
          eventType: "invoice.overdue",
        });
      }
      sent += 1;
      continue;
    }

    const window = coiUpcomingWindow(days);
    if (!window) {
      skipped += 1;
      continue;
    }

    const type = `${typePrefix}_expiry_${window}d`;
    if (await alreadySent(type, doc.id)) {
      skipped += 1;
      continue;
    }

    if (doc.tenant.email?.trim()) {
      await sendVaultDocExpiryTenantReminderEmail({
        kind: category.kind,
        to: doc.tenant.email.trim(),
        tenantName: doc.tenant.name,
        salonName,
        docLabel,
        expiresAt,
        expired: false,
        daysRemaining: window,
        ownerId: owner.id,
        docId: doc.id,
      });
    }
    if (owner.email?.trim()) {
      await sendVaultDocExpiryOwnerAlertEmail({
        kind: category.kind,
        to: owner.email.trim(),
        tenantName: doc.tenant.name,
        docLabel,
        expiresAt,
        expired: false,
        daysRemaining: window,
        ownerId: owner.id,
        docId: doc.id,
      });
    }
    sent += 1;
  }

  return { sent, skipped };
}
