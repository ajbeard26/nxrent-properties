import "server-only";

import { Prisma } from "@/generated/prisma/client";
import { prisma, prismaNxrentPlanPayment } from "@/lib/prisma";
import { getPlatformStripe } from "@/lib/stripe-server";
import { ownerPlanCatchupCycleKey } from "@/lib/owner-plan-catchup-key";
import { recentPlanPaymentCoversCycle } from "@/lib/owner-plan-cycle-guard";
import {
  chargeOwnerPlanMissedCycleOnStripe,
  getSubscriptionPeriodEnd,
} from "@/lib/owner-plan-charge-stripe";
import {
  addBillingMonths,
  billingDayStart,
  resolveOwnerNextChargeAfterStripePayment,
} from "@/lib/owner-subscription-next-charge";
import { recordNxrentPlanPayment } from "@/lib/record-nxrent-plan-payment";
import { invoicePaymentIntentId } from "@/lib/stripe-invoice-helpers";
import { normalizeBillingInterval } from "@/lib/billing-interval";
import { ownerPlanAdvanceMonths } from "@/lib/owner-plan-invoice-qualify";

const DAY_MS = 24 * 60 * 60 * 1000;
const PLAN_REPAIR_LEASE_MS = 10 * 60 * 1000;

async function claimPlanRepair(ownerId: string): Promise<"claimed" | "busy" | "unavailable"> {
  const now = new Date();
  try {
    const claimed = await prisma.salonOwner.updateMany({
      where: {
        id: ownerId,
        OR: [{ planRepairLeaseUntil: null }, { planRepairLeaseUntil: { lt: now } }],
      },
      data: { planRepairLeaseUntil: new Date(now.getTime() + PLAN_REPAIR_LEASE_MS) },
    });
    return claimed.count === 1 ? "claimed" : "busy";
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2022") {
      console.error("[plan-repair] lease column is not ready");
      return "unavailable";
    }
    throw error;
  }
}

async function releasePlanRepair(ownerId: string) {
  await prisma.salonOwner
    .update({ where: { id: ownerId }, data: { planRepairLeaseUntil: null } })
    .catch((error) => console.error("[plan-repair] lease release failed", error));
}
/** Buffer past the expected renewal before we treat a far-out nextChargeAt as a skipped cycle. */
const OWNER_PLAN_SKIP_DETECT_DAYS = 2;

type OwnerPlanSkipCandidate = {
  ownerId: string;
  email: string;
  salonName: string | null;
  stripeSubscriptionId: string;
  lastPaidAt: Date;
  nextChargeAt: Date | null;
  expectedNextChargeAt: Date;
};

/** Owners whose last paid plan charge is overdue while next bill is still farther out. */
async function findOwnersWithSkippedPlanBilling(
  now: Date = new Date(),
): Promise<OwnerPlanSkipCandidate[]> {
  const owners = await prisma.salonOwner.findMany({
    where: {
      billingSubscriptions: { none: {} },
      closureRequestedAt: null,
      stripeSubscriptionId: { not: null },
      stripeSubscriptionStatus: { in: ["active", "trialing", "past_due", "unpaid"] },
    },
    select: {
      id: true,
      email: true,
      salonName: true,
      stripeSubscriptionId: true,
      billingInterval: true,
      ownerSubscriptionNextChargeAt: true,
    },
  });

  const out: OwnerPlanSkipCandidate[] = [];
  for (const owner of owners) {
    const subId = owner.stripeSubscriptionId?.trim();
    if (!subId) continue;

    const intervalMonths = ownerPlanAdvanceMonths(
      normalizeBillingInterval(owner.billingInterval),
    );

    // Ignore tiny ledger rows (proration cents) when detecting a skipped renewal cycle.
    const last = await prismaNxrentPlanPayment.findFirst({
      where: { ownerId: owner.id, amountCents: { gte: 500 } },
      orderBy: { paidAt: "desc" },
      select: { paidAt: true },
    });
    if (!last) continue;
    if (recentPlanPaymentCoversCycle(last.paidAt, now)) continue;

    const expectedNext = addBillingMonths(billingDayStart(last.paidAt), intervalMonths);
    // Wait a couple days after the expected renewal so a same-day Stripe lag is not a "skip".
    if (expectedNext.getTime() + OWNER_PLAN_SKIP_DETECT_DAYS * DAY_MS > now.getTime()) continue;

    const storedNext = owner.ownerSubscriptionNextChargeAt
      ? billingDayStart(owner.ownerSubscriptionNextChargeAt)
      : null;

    // Skipped when expected renewal is already due but stored next is still later.
    if (storedNext && storedNext.getTime() > expectedNext.getTime() + 5 * DAY_MS) {
      out.push({
        ownerId: owner.id,
        email: owner.email,
        salonName: owner.salonName,
        stripeSubscriptionId: subId,
        lastPaidAt: last.paidAt,
        nextChargeAt: storedNext,
        expectedNextChargeAt: expectedNext,
      });
      continue;
    }

    // Also catch: next charge already past / missing while last payment's renewal is overdue.
    if (!storedNext || storedNext.getTime() <= now.getTime()) {
      out.push({
        ownerId: owner.id,
        email: owner.email,
        salonName: owner.salonName,
        stripeSubscriptionId: subId,
        lastPaidAt: last.paidAt,
        nextChargeAt: storedNext,
        expectedNextChargeAt: expectedNext,
      });
    }
  }

  return out;
}

type RepairOwnerPlanBillingResult =
  | { ok: true; charged: boolean; invoiceId?: string; nextChargeAt: string; note: string }
  | { ok: false; error: string };

/**
 * Admin Charge now / cron catch-up for a missed NXRENT plan renewal:
 * charge via Stripe (trial end → cycle reset → catch-up invoice), record NxrentPlanPayment,
 * clear pay hold, set nextChargeAt to the next midnight-ET anniversary.
 */
export async function repairOwnerPlanBillingCycle(
  ownerId: string,
): Promise<RepairOwnerPlanBillingResult> {
  const managed = await prisma.ownerBillingSubscription.findUnique({ where: { currentOwnerId: ownerId } });
  if (managed) return { ok: false, error: "This subscription uses automated recovery. Use billing reconciliation or the existing hosted invoice; do not create catch-up charges." };
  const stripe = await getPlatformStripe({ timeout: 20_000, maxNetworkRetries: 1 });
  if (!stripe) return { ok: false, error: "Stripe is not configured" };

  const owner = await prisma.salonOwner.findUnique({
    where: { id: ownerId },
    select: {
      id: true,
      email: true,
      name: true,
      salonName: true,
      selectedPlan: true,
      billingInterval: true,
      stripeSubscriptionId: true,
      stripeSubscriptionStatus: true,
      ownerSubscriptionNextChargeAt: true,
    },
  });
  if (!owner?.stripeSubscriptionId) {
    return {
      ok: false,
      error:
        "Owner has no Stripe subscription. They must re-subscribe from Billing before Charge now can collect.",
    };
  }

  const statusLocal = (owner.stripeSubscriptionStatus || "").trim().toLowerCase();
  if (statusLocal === "canceled" || statusLocal === "incomplete_expired") {
    return {
      ok: false,
      error:
        "Stripe subscription is canceled. Charge now cannot bill a dead sub — have the owner re-subscribe (Billing → update plan), then Charge now if a cycle was still missed.",
    };
  }

  const intervalMonths = ownerPlanAdvanceMonths(
    normalizeBillingInterval(owner.billingInterval),
  );

  const claim = await claimPlanRepair(owner.id);
  if (claim === "busy") {
    return { ok: false, error: "A plan repair is already running for this workspace." };
  }

  try {
  const last = await prismaNxrentPlanPayment.findFirst({
    where: { ownerId: owner.id, amountCents: { gte: 500 } },
    orderBy: { paidAt: "desc" },
    select: { paidAt: true, amountCents: true, plan: true },
  });

  if (last && recentPlanPaymentCoversCycle(last.paidAt)) {
    const nextChargeAt =
      owner.ownerSubscriptionNextChargeAt && owner.ownerSubscriptionNextChargeAt.getTime() > Date.now()
        ? owner.ownerSubscriptionNextChargeAt
        : addBillingMonths(billingDayStart(last.paidAt), intervalMonths);
    return {
      ok: true,
      charged: false,
      nextChargeAt: nextChargeAt.toISOString(),
      note: `Already collected $${(last.amountCents / 100).toFixed(2)} on ${last.paidAt.toISOString().slice(0, 10)}. No second catch-up invoice was created.`,
    };
  }

  const charged = await chargeOwnerPlanMissedCycleOnStripe({
    stripe,
    subscriptionId: owner.stripeSubscriptionId,
    ownerId: owner.id,
    selectedPlan: owner.selectedPlan,
    lastAmountCents: last?.amountCents ?? null,
    lastPlan: last?.plan ?? null,
    cycleKey: ownerPlanCatchupCycleKey(last?.paidAt ?? null),
  });

  if (!charged.ok) {
    if (charged.canceledStatus) {
      await prisma.salonOwner.update({
        where: { id: owner.id },
        data: { stripeSubscriptionStatus: charged.canceledStatus },
      });
    }
    return { ok: false, error: charged.error };
  }

  const { sub, amountPaid, invoiceId, paidInvoice, customerId } = charged;
  const periodEnd = getSubscriptionPeriodEnd(sub);
  const chargePaidAt =
    paidInvoice && typeof paidInvoice.status_transitions?.paid_at === "number"
      ? new Date(paidInvoice.status_transitions.paid_at * 1000)
      : amountPaid > 0
        ? new Date()
        : last?.paidAt ?? new Date();

  const dueSeed = owner.ownerSubscriptionNextChargeAt ?? last?.paidAt ?? chargePaidAt;
  let nextChargeAt =
    resolveOwnerNextChargeAfterStripePayment(periodEnd, dueSeed, {
      paidAt: chargePaidAt,
      intervalMonths,
    }) ?? addBillingMonths(billingDayStart(chargePaidAt), intervalMonths);
  if (amountPaid > 0 && nextChargeAt.getTime() <= Date.now()) {
    nextChargeAt =
      periodEnd && periodEnd.getTime() > Date.now()
        ? billingDayStart(periodEnd)
        : addBillingMonths(billingDayStart(new Date()), intervalMonths);
  }

  if (amountPaid > 0 && invoiceId) {
    await recordNxrentPlanPayment({
      ownerId: owner.id,
      amountCents: amountPaid,
      currency: paidInvoice?.currency ?? "usd",
      plan: last?.plan || owner.selectedPlan,
      source: "subscription_invoice",
      billingReason: paidInvoice?.billing_reason ?? "manual_catchup",
      stripeInvoiceId: invoiceId,
      stripePaymentIntentId: invoicePaymentIntentId(paidInvoice),
      stripeCustomerId: customerId,
      invoiceNumber: paidInvoice?.number ?? null,
      salonNameSnapshot: owner.salonName,
      ownerName: owner.name,
      ownerEmail: owner.email,
      paidAt: chargePaidAt,
    });
  }

  await prisma.salonOwner.update({
    where: { id: owner.id },
    data: {
      stripeSubscriptionStatus: sub.status,
      stripeCurrentPeriodEnd: periodEnd,
      ownerSubscriptionNextChargeAt: nextChargeAt,
      ...(amountPaid > 0
        ? {
            workspaceStanding: "ACTIVE" as const,
            workspaceStandingNote: null,
            workspaceStandingSetAt: new Date(),
          }
        : {}),
    },
  });

  return {
    ok: true,
    charged: amountPaid > 0,
    invoiceId,
    nextChargeAt: nextChargeAt.toISOString(),
    note:
      amountPaid > 0
        ? `Charged $${(amountPaid / 100).toFixed(2)} and reset billing cycle (next midnight ET: ${nextChargeAt.toISOString()}).`
        : "Billing cycle reset to now. Stripe will finalize the invoice shortly — refresh plan payments.",
  };
  } finally {
    if (claim === "claimed") await releasePlanRepair(owner.id);
  }
}

/** Cron helper: repair skipped plan cycles for all detected owners. */
export async function repairSkippedOwnerPlanBillingCycles(limit = 100): Promise<{
  checked: number;
  repaired: number;
  charged: number;
  errors: { ownerId: string; error: string }[];
}> {
  const candidates = await findOwnersWithSkippedPlanBilling();
  const slice = candidates.slice(0, limit);
  let repaired = 0;
  let charged = 0;
  const errors: { ownerId: string; error: string }[] = [];

  for (const c of slice) {
    try {
      // First clamp local next charge so standing/reminders are correct even if Stripe charge fails.
      await prisma.salonOwner.update({
        where: { id: c.ownerId },
        data: { ownerSubscriptionNextChargeAt: c.expectedNextChargeAt },
      });

      const result = await repairOwnerPlanBillingCycle(c.ownerId);
      if (!result.ok) {
        if (!result.error.includes("already running")) {
          errors.push({ ownerId: c.ownerId, error: result.error });
        }
        continue;
      }
      repaired += 1;
      if (result.charged) charged += 1;
    } catch (e) {
      errors.push({
        ownerId: c.ownerId,
        error: e instanceof Error ? e.message : "repair failed",
      });
    }
  }

  return { checked: candidates.length, repaired, charged, errors };
}
