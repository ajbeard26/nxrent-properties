import "server-only";

import { prisma } from "@/lib/prisma";
import { getPlatformStripe } from "@/lib/stripe-server";
import { loadStripeConnectPayoutSnapshot } from "@/lib/stripe-connect-payouts";

export type OwnerPayoutPulse = {
  weekStartIso: string;
  weekEndIso: string;
  currency: string;
  /** Confirmed renter payments settled this week (Stripe + Square + manual). */
  settledPayments: {
    count: number;
    amount: number;
    stripeAmount: number;
    squareAmount: number;
    otherAmount: number;
  };
  /** Stripe Connect bank payouts that arrived/paid this week (NXRENT collects / Connect). */
  stripeConnectPayouts: {
    count: number;
    amountCents: number;
    available: boolean;
  };
};

function startOfUtcWeek(d = new Date()): Date {
  const day = d.getUTCDay();
  const diff = (day + 6) % 7; // Monday-start week
  const start = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  start.setUTCDate(start.getUTCDate() - diff);
  start.setUTCHours(0, 0, 0, 0);
  return start;
}

export async function loadOwnerPayoutPulse(ownerId: string): Promise<OwnerPayoutPulse> {
  const owner = await prisma.salonOwner.findUnique({
    where: { id: ownerId },
    select: {
      currency: true,
      stripeConnectAccountId: true,
      stripeConnectPayoutsEnabled: true,
    },
  });
  const currency = (owner?.currency || "USD").toUpperCase();
  const weekStart = startOfUtcWeek();
  const weekEnd = new Date(weekStart);
  weekEnd.setUTCDate(weekEnd.getUTCDate() + 7);

  const tenants = await prisma.tenant.findMany({
    where: { location: { ownerId } },
    select: { id: true },
  });
  const tenantIds = tenants.map((t) => t.id);

  const payments =
    tenantIds.length === 0
      ? []
      : await prisma.payment.findMany({
          where: {
            tenantId: { in: tenantIds },
            recordStatus: "CONFIRMED",
            OR: [
              { settledAt: { gte: weekStart, lt: weekEnd } },
              { settledAt: null, createdAt: { gte: weekStart, lt: weekEnd } },
            ],
          },
          select: { amount: true, method: true, stripePaymentIntentId: true, squarePaymentId: true },
        });

  let stripeAmount = 0;
  let squareAmount = 0;
  let otherAmount = 0;
  for (const p of payments) {
    if (p.stripePaymentIntentId) {
      stripeAmount += p.amount;
    } else if (p.squarePaymentId) {
      squareAmount += p.amount;
    } else {
      otherAmount += p.amount;
    }
  }

  let connectCount = 0;
  let connectCents = 0;
  let connectAvailable = false;
  if (owner?.stripeConnectAccountId && owner.stripeConnectPayoutsEnabled) {
    try {
      const stripe = await getPlatformStripe();
      if (!stripe) throw new Error("Stripe unavailable");
      const snap = await loadStripeConnectPayoutSnapshot(stripe, owner.stripeConnectAccountId);
      connectAvailable = true;
      for (const payout of snap.recentPayouts) {
        if (payout.status !== "paid" && payout.status !== "in_transit") continue;
        const at = new Date(payout.arrivalAt || payout.createdAt);
        if (at >= weekStart && at < weekEnd) {
          connectCount += 1;
          connectCents += payout.amountCents;
        }
      }
    } catch {
      connectAvailable = false;
    }
  }

  return {
    weekStartIso: weekStart.toISOString(),
    weekEndIso: weekEnd.toISOString(),
    currency,
    settledPayments: {
      count: payments.length,
      amount: stripeAmount + squareAmount + otherAmount,
      stripeAmount,
      squareAmount,
      otherAmount,
    },
    stripeConnectPayouts: {
      count: connectCount,
      amountCents: connectCents,
      available: connectAvailable,
    },
  };
}
