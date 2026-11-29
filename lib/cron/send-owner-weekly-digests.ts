import { prisma } from "@/lib/prisma";
import { sendOwnerWeeklyDigestEmail, getSmtpConfig } from "@/lib/email";
import { canUseOwnerWeeklyDigest } from "@/lib/plans";
import { isNotificationChannelEnabled } from "@/lib/notification-preference-check";
import { DEFAULT_LEASE_EXPIRY_ALERT_DAYS } from "@/lib/lease-alerts";
import { sendOwnerAlertSms } from "@/lib/sms";

function addDays(d: Date, n: number) {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}

type SendOwnerWeeklyDigestsResult = {
  ok: true;
  smtpEnabled: boolean;
  processed: number;
  sent: number;
  skippedThrottle: number;
  skippedPlan: number;
  failed: number;
};

const THROTTLE_DAYS = 6.5;

/**
 * Sends at most one digest per owner per ~7 days (daily cron safe).
 * Requires SMTP enabled in SystemConfig; Growth+ plans only.
 */
export async function sendOwnerWeeklyDigests(): Promise<SendOwnerWeeklyDigestsResult> {
  const smtp = await getSmtpConfig();
  const owners = await prisma.salonOwner.findMany({
    where: {
      closureRequestedAt: null,
      OR: [{ weeklyDigestEnabled: true }, { weeklyDigestSmsEnabled: true }],
    },
    select: {
      id: true,
      userId: true,
      email: true,
      name: true,
      salonName: true,
      selectedPlan: true,
      weeklyDigestEnabled: true,
      weeklyDigestSentAt: true,
      weeklyDigestSmsEnabled: true,
      weeklyDigestSmsSentAt: true,
      ownerSmsPhone: true,
      ownerSmsAlertsEnabled: true,
      ownerSmsConsentAt: true,
      weeklyDigestIncludeInvoices: true,
      weeklyDigestIncludeRenewals: true,
      weeklyDigestIncludeWorkOrders: true,
      weeklyDigestIncludeSupportTickets: true,
      leaseExpiryAlertDays: true,
    },
  });

  let processed = 0;
  let sent = 0;
  let skippedThrottle = 0;
  let skippedPlan = 0;
  let failed = 0;
  const now = new Date();

  for (const owner of owners) {
    if (!canUseOwnerWeeklyDigest(owner.selectedPlan)) {
      skippedPlan += 1;
      continue;
    }
    const daysSince = (value: Date | null) => value ? (now.getTime() - value.getTime()) / (1000 * 60 * 60 * 24) : Infinity;
    const emailPreference = !owner.userId || await isNotificationChannelEnabled(owner.userId, "owner.weekly_digest", "email");
    const emailDue = Boolean(smtp.enabled && owner.weeklyDigestEnabled && owner.email?.trim() && emailPreference && daysSince(owner.weeklyDigestSentAt) >= THROTTLE_DAYS);
    const smsDue = Boolean(owner.weeklyDigestSmsEnabled && owner.ownerSmsAlertsEnabled && owner.ownerSmsConsentAt && owner.ownerSmsPhone?.trim() && daysSince(owner.weeklyDigestSmsSentAt) >= THROTTLE_DAYS);
    if (!emailDue && !smsDue) {
      skippedThrottle += 1;
      continue;
    }

    processed += 1;

    const leaseWindowDays = owner.leaseExpiryAlertDays ?? DEFAULT_LEASE_EXPIRY_ALERT_DAYS;
    const [overdueInvoices, openInvoices, renewalsNextAlertWindow, openWorkOrders, openSupportTickets] = await Promise.all([
      owner.weeklyDigestIncludeInvoices
        ? prisma.invoice.count({
            where: {
              tenant: { suite: { location: { ownerId: owner.id } } },
              OR: [{ status: "OVERDUE" }, { status: "PENDING", dueDate: { not: null, lt: now } }],
            },
          })
        : Promise.resolve(0),
      owner.weeklyDigestIncludeInvoices
        ? prisma.invoice.count({
            where: {
              status: { in: ["PENDING", "OVERDUE"] },
              tenant: { suite: { location: { ownerId: owner.id } } },
            },
          })
        : Promise.resolve(0),
      owner.weeklyDigestIncludeRenewals
        ? prisma.tenant.count({
            where: {
              suite: { location: { ownerId: owner.id } },
              leaseEndsAt: { gte: now, lte: addDays(now, leaseWindowDays) },
            },
          })
        : Promise.resolve(0),
      owner.weeklyDigestIncludeWorkOrders
        ? prisma.workOrder.count({
            where: {
              ownerId: owner.id,
              status: { not: "COMPLETED" },
            },
          })
        : Promise.resolve(0),
      owner.weeklyDigestIncludeSupportTickets
        ? prisma.supportTicket.count({
            where: {
              ownerId: owner.id,
              status: { in: ["OPEN", "IN_PROGRESS"] },
            },
          })
        : Promise.resolve(0),
    ]);

    const ownerName = owner.name?.trim() || "there";
    const salonName = owner.salonName?.trim() || "Your salon";

    const update: { weeklyDigestSentAt?: Date; weeklyDigestSmsSentAt?: Date } = {};
    if (emailDue) {
      const result = await sendOwnerWeeklyDigestEmail({
        to: owner.email!.trim(), ownerName, salonName, overdueCount: overdueInvoices, openInvoices,
        renewalsNextAlertWindow, leaseAlertWindowDays: leaseWindowDays, openWorkOrders, openSupportTickets,
        includeInvoices: owner.weeklyDigestIncludeInvoices, includeRenewals: owner.weeklyDigestIncludeRenewals,
        includeWorkOrders: owner.weeklyDigestIncludeWorkOrders, includeSupportTickets: owner.weeklyDigestIncludeSupportTickets,
        ownerId: owner.id,
      });
      if (result.ok) { update.weeklyDigestSentAt = now; sent += 1; } else failed += 1;
    }
    if (smsDue) {
      const result = await sendOwnerAlertSms({
        owner,
        category: "digest",
        respectQuietHours: true,
        type: "owner_weekly_digest",
        body: `${salonName} weekly: ${overdueInvoices} overdue, ${openInvoices} open invoices, ${renewalsNextAlertWindow} renewals, ${openWorkOrders} work orders, ${openSupportTickets} support tickets. Open NXRENT: ${(process.env.NEXT_PUBLIC_APP_URL || "https://nxrent.com").replace(/\/$/, "")}/notifications`,
      });
      if (result.ok) { update.weeklyDigestSmsSentAt = now; sent += 1; } else if (!result.skipped) failed += 1;
    }
    if (Object.keys(update).length) await prisma.salonOwner.update({ where: { id: owner.id }, data: update });
  }

  return {
    ok: true,
    smtpEnabled: smtp.enabled,
    processed,
    sent,
    skippedThrottle,
    skippedPlan,
    failed,
  };
}
