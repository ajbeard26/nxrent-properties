import "server-only";
import { prisma } from "@/lib/prisma";
import { getSmsQuotaSnapshot, resolveSmsOwnerGate, type SmsQuotaSnapshot } from "@/lib/sms";

export type SmsUsageBreakdown = {
  quota: SmsQuotaSnapshot;
  yearMonth: string;
  outbound: number;
  inbound: number;
  reminders: number;
  messaging: number;
  failed: number;
  packsCheckoutEnabled: boolean;
};

function utcYearMonth(d = new Date()): string {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

function monthRangeUtc(yearMonth: string): { gte: Date; lt: Date } {
  const [y, m] = yearMonth.split("-").map((x) => Number(x));
  const gte = new Date(Date.UTC(y, m - 1, 1));
  const lt = new Date(Date.UTC(y, m, 1));
  return { gte, lt };
}

export async function getSmsUsageBreakdown(ownerId: string): Promise<SmsUsageBreakdown | null> {
  const owner = await resolveSmsOwnerGate(ownerId);
  if (!owner) return null;
  const quota = await getSmsQuotaSnapshot(owner);
  const yearMonth = utcYearMonth();
  const range = monthRangeUtc(yearMonth);

  const [inbound, reminders, messaging, failed] = await Promise.all([
    prisma.smsLog.count({
      where: { ownerId, createdAt: range, status: "inbound" },
    }),
    prisma.smsLog.count({
      where: {
        ownerId,
        createdAt: range,
        status: { in: ["sent", "delivered", "queued"] },
        OR: [
          { type: { contains: "due" } },
          { type: { contains: "overdue" } },
          { type: { contains: "dunning" } },
          { type: { contains: "reminder" } },
        ],
      },
    }),
    prisma.smsLog.count({
      where: {
        ownerId,
        createdAt: range,
        status: { in: ["sent", "delivered", "queued"] },
        type: { in: ["sms_owner_message", "maintenance_message", "maintenance_sms_update"] },
      },
    }),
    prisma.smsLog.count({
      where: { ownerId, createdAt: range, status: "failed" },
    }),
  ]);

  return {
    quota,
    yearMonth,
    outbound: quota.used,
    inbound,
    reminders,
    messaging,
    failed,
    /** Pack Stripe checkout stays disabled until product activates prices. */
    packsCheckoutEnabled: false,
  };
}
