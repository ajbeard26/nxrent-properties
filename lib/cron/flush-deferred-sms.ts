import { prisma } from "@/lib/prisma";
import { digitsPhone, dispatchProviderSms } from "@/lib/sms";
import { isSmsQuietHours } from "@/lib/zoned-time";
import { tenantSmsConsentOk } from "@/lib/sms";

function yearMonth(now: Date) {
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** Sends SMS that was held for quiet hours (21:00–08:00 in the salon time zone). */
export async function flushDeferredSms(now = new Date()) {
  const rows = await prisma.smsLog.findMany({
    where: { status: "deferred" },
    orderBy: { createdAt: "asc" },
    take: 40,
    select: {
      id: true,
      to: true,
      type: true,
      body: true,
      error: true,
      ownerId: true,
      relatedInvoiceId: true,
      owner: { select: { timeZone: true, ownerSmsConsentAt: true, ownerSmsAlertsEnabled: true } },
    },
  });

  let sent = 0;
  let waiting = 0;
  let skipped = 0;
  let failed = 0;

  for (const row of rows) {
    const zone = row.owner?.timeZone;
    if (isSmsQuietHours(now, zone)) {
      waiting += 1;
      continue;
    }
    const claim = await prisma.smsLog.updateMany({
      where: { id: row.id, status: "deferred" },
      data: { status: "sending" },
    });
    if (claim.count !== 1) continue;

    const to = digitsPhone(row.to);
    if (!to || !row.body?.trim()) {
      await prisma.smsLog.update({
        where: { id: row.id },
        data: { status: "skipped", error: "missing destination" },
      });
      skipped += 1;
      continue;
    }

    if (row.relatedInvoiceId) {
      const invoice = await prisma.invoice.findUnique({
        where: { id: row.relatedInvoiceId },
        select: {
          tenant: {
            select: {
              phone: true,
              smsNotificationsEnabled: true,
              smsConsentAt: true,
              phoneVerifiedAt: true,
            },
          },
        },
      });
      if (!invoice || !tenantSmsConsentOk(invoice.tenant)) {
        await prisma.smsLog.update({
          where: { id: row.id },
          data: { status: "skipped", error: "consent withdrawn" },
        });
        skipped += 1;
        continue;
      }
    } else if (row.type.startsWith("vacancy_followup_sms") && row.ownerId) {
      const prospect = await prisma.waitlistEntry.findFirst({
        where: { ownerId: row.ownerId, phone: { not: null }, smsConsentAt: { not: null }, followUpSequencePausedAt: null },
        select: { id: true, phone: true, smsNotificationsEnabled: true },
      });
      const samePhone = prospect && digitsPhone(prospect.phone) === to && prospect.smsNotificationsEnabled !== false;
      if (!samePhone) {
        await prisma.smsLog.update({
          where: { id: row.id },
          data: { status: "skipped", error: "consent withdrawn" },
        });
        skipped += 1;
        continue;
      }
    } else if (row.owner && !row.owner.ownerSmsConsentAt) {
      await prisma.smsLog.update({
        where: { id: row.id },
        data: { status: "skipped", error: "owner consent withdrawn" },
      });
      skipped += 1;
      continue;
    }

    const result = await dispatchProviderSms(to, row.body);
    if (!result.ok) {
      await prisma.smsLog.update({
        where: { id: row.id },
        data: { status: "failed", error: result.error.slice(0, 400) },
      });
      failed += 1;
      continue;
    }

    await prisma.smsLog.update({
      where: { id: row.id },
      data: {
        status: result.status === "queued" ? "queued" : "sent",
        providerMessageId: result.messageId,
        providerStatus: result.status,
        error: null,
      },
    });
    if (row.ownerId && row.error?.includes("quota")) {
      const period = yearMonth(now);
      await prisma.smsUsageMonth.upsert({
        where: { ownerId_yearMonth: { ownerId: row.ownerId, yearMonth: period } },
        create: { ownerId: row.ownerId, yearMonth: period, sentCount: 1 },
        update: { sentCount: { increment: 1 } },
      }).catch((error) => console.error("[cron] sms quota increment", error));
    }
    sent += 1;
  }

  return { checked: rows.length, sent, waiting, skipped, failed };
}
