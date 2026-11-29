import { runWorkspaceClosures } from "@/lib/workspace-closure-service";
import { prisma } from "@/lib/prisma";
import { runOwnerBillingLifecycle } from "@/lib/owner-billing-lifecycle";
import { runPermanentWorkspaceClosures } from "@/lib/permanent-workspace-closure";
import {
  resolveBillingHoldNote,
  shouldPlaceOwnerOnBillingHold,
  type OwnerBillingEscalationInput,
} from "@/lib/owner-billing-escalation";
import { getOwnerBillingEscalationPolicy } from "@/lib/owner-billing-escalation-policy";
import { reconcileOwnerBillingStanding } from "@/lib/owner-billing-standing";
import { placeOwnerOnBillingHoldOnce } from "@/lib/owner-billing-hold-notify";
import {
  addBillingMonths,
  billingDayStart,
  resolveStripeOwnerChargeAnchor,
} from "@/lib/owner-subscription-next-charge";
import { repairSkippedOwnerPlanBillingCycles } from "@/lib/owner-plan-billing-repair";
import { getSubscriptionPeriodEnd } from "@/lib/owner-plan-charge-stripe";
import { getPlatformStripe } from "@/lib/stripe-server";
import { resolvePlanTierFromStripePriceId } from "@/lib/stripe-plan-prices";
import { normalizeBillingInterval } from "@/lib/billing-interval";
import { ownerPlanAdvanceMonths } from "@/lib/owner-plan-invoice-qualify";

/** Normalize stored next-charge dates to midnight America/New_York on the same calendar day. */
async function repairMisalignedBillingAnchors(): Promise<number> {
  const owners = await prisma.salonOwner.findMany({
    where: { billingSubscriptions: { none: {} }, ownerSubscriptionNextChargeAt: { not: null } },
    select: {
      id: true,
      createdAt: true,
      ownerSubscriptionNextChargeAt: true,
    },
  });

  let repaired = 0;
  for (const owner of owners) {
    const raw = owner.ownerSubscriptionNextChargeAt!;
    const aligned = billingDayStart(raw);
    if (aligned.getTime() === raw.getTime()) continue;
    await prisma.salonOwner.update({
      where: { id: owner.id },
      data: { ownerSubscriptionNextChargeAt: aligned },
    });
    repaired += 1;
  }
  return repaired;
}

/** Fix anchors that were advanced to period-end while Stripe subscription is still past_due. */
async function repairPastDueStripeAnchors(now: Date): Promise<number> {
  const misaligned = await prisma.salonOwner.findMany({
    where: {
      billingSubscriptions: { none: {} },
      stripeSubscriptionStatus: { in: ["past_due", "unpaid"] },
      stripeCurrentPeriodEnd: { not: null },
      ownerSubscriptionNextChargeAt: { not: null, gt: now },
    },
    select: {
      id: true,
      stripeSubscriptionStatus: true,
      stripeCurrentPeriodEnd: true,
      ownerSubscriptionNextChargeAt: true,
      billingInterval: true,
    },
  });

  let repaired = 0;
  for (const owner of misaligned) {
    const periodEnd = owner.stripeCurrentPeriodEnd!;
    const periodStart = addBillingMonths(
      periodEnd,
      -ownerPlanAdvanceMonths(normalizeBillingInterval(owner.billingInterval)),
    );
    const corrected = resolveStripeOwnerChargeAnchor(
      periodStart,
      periodEnd,
      owner.stripeSubscriptionStatus,
      owner.ownerSubscriptionNextChargeAt,
    );
    if (!corrected) continue;
    const prev = owner.ownerSubscriptionNextChargeAt!.getTime();
    if (corrected.getTime() === prev) continue;
    await prisma.salonOwner.update({
      where: { id: owner.id },
      data: { ownerSubscriptionNextChargeAt: billingDayStart(corrected) },
    });
    repaired += 1;
  }
  return repaired;
}

/**
 * Stripe's current_period_end is authoritative for active/trialing subscriptions
 * (same source Dynasty-style admin “Stripe” next-bill uses). Skipped-month catch-up
 * is handled separately by repairSkippedOwnerPlanBillingCycles.
 */
async function repairActiveStripeAnchors(): Promise<number> {
  const owners = await prisma.salonOwner.findMany({
    where: {
      billingSubscriptions: { none: {} },
      stripeSubscriptionStatus: { in: ["active", "trialing"] },
      stripeCurrentPeriodEnd: { not: null },
    },
    select: {
      id: true,
      selectedPlan: true,
      billingInterval: true,
      stripeSubscriptionId: true,
      stripeCurrentPeriodEnd: true,
      ownerSubscriptionNextChargeAt: true,
    },
  });

  let repaired = 0;
  for (const owner of owners) {
    let periodEnd = owner.stripeCurrentPeriodEnd!;
    const data: {
      ownerSubscriptionNextChargeAt?: Date;
      stripeCurrentPeriodEnd?: Date;
      selectedPlan?: "SOLO" | "GROWTH" | "SCALE";
      billingInterval?: string;
    } = {};

    // Keep selectedPlan / interval / period end aligned with the live Stripe subscription.
    if (owner.stripeSubscriptionId?.trim()) {
      try {
        const stripe = await getPlatformStripe();
        if (stripe) {
          const sub = await stripe.subscriptions.retrieve(owner.stripeSubscriptionId);
          const liveEnd = getSubscriptionPeriodEnd(sub);
          if (liveEnd) periodEnd = liveEnd;
          const priceId = sub.items?.data?.[0]?.price?.id ?? null;
          const interval = sub.items?.data?.[0]?.price?.recurring?.interval;
          const plan = await resolvePlanTierFromStripePriceId(priceId);
          if (plan && plan !== owner.selectedPlan) {
            data.selectedPlan = plan;
          }
          if (interval === "year" || interval === "month") {
            const nextInterval = interval === "year" ? "year" : "month";
            if (owner.billingInterval !== nextInterval) {
              data.billingInterval = nextInterval;
            }
          }
        }
      } catch (e) {
        console.error(
          `[reconcile-billing-standing] plan sync failed owner=${owner.id}`,
          e instanceof Error ? e.message : e,
        );
      }
    }

    const nextChargeAt = billingDayStart(periodEnd);
    if (owner.stripeCurrentPeriodEnd?.getTime() !== periodEnd.getTime()) {
      data.stripeCurrentPeriodEnd = periodEnd;
    }
    if (owner.ownerSubscriptionNextChargeAt?.getTime() !== nextChargeAt.getTime()) {
      data.ownerSubscriptionNextChargeAt = nextChargeAt;
    }

    if (Object.keys(data).length === 0) continue;
    await prisma.salonOwner.update({
      where: { id: owner.id },
      data,
    });
    repaired += 1;
  }
  return repaired;
}

async function restoreEligibleBillingHolds(
  _policy: Awaited<ReturnType<typeof getOwnerBillingEscalationPolicy>>,
  _now: Date,
): Promise<number> {
  const held = await prisma.salonOwner.findMany({
    where: {
      billingSubscriptions: { none: {} },
      workspaceStanding: { in: ["PAYMENT_REQUIRED", "SUSPENDED"] },
      closureRequestedAt: null,
    },
    select: {
      id: true,
      email: true,
      name: true,
      salonName: true,
      createdAt: true,
      referralCreditBalanceMonths: true,
      referralCreditBalanceDays: true,
      ownerSubscriptionNextChargeAt: true,
      stripeSubscriptionStatus: true,
      stripeCurrentPeriodEnd: true,
      workspaceStanding: true,
      workspaceStandingNote: true,
      workspaceStandingSetAt: true,
      closureRequestedAt: true,
      ownerSmsPhone: true,
      ownerSmsAlertsEnabled: true,
      ownerSmsPaymentReceivedEnabled: true,
      ownerSmsBillingEnabled: true,
      ownerSmsConsentAt: true,
    },
  });

  let restored = 0;
  for (const owner of held) {
    try {
      const result = await reconcileOwnerBillingStanding(owner);
      if (result.workspaceStanding === "ACTIVE") {
        restored += 1;
      }
    } catch (e) {
      console.error(`[reconcile-billing-standing] restore failed owner=${owner.id}`, e);
    }
  }
  return restored;
}

/**
 * Daily: ACTIVE owners who are billable (past trial/credits) and past the configured
 * post-due window → PAYMENT_REQUIRED. payment-hold-escalate suspends after days on hold.
 */
export async function reconcileBillingStanding(): Promise<{
  checked: number;
  flagged: number;
  alreadyHeld: number;
  anchorsRepaired: number;
  midnightAnchorsAligned: number;
  pastAnchorsRepaired: number;
  holdsRestored: number;
  skippedCyclesChecked: number;
  skippedCyclesRepaired: number;
  skippedCyclesCharged: number;
  errors: { ownerId: string; error: string }[];
  policy: { hoursAfterDueForHold: number; daysOnHoldBeforeSuspend: number };
}> {
  await runWorkspaceClosures();
  await runPermanentWorkspaceClosures();
  const lifecycle = await runOwnerBillingLifecycle();
  const now = new Date();
  const policy = await getOwnerBillingEscalationPolicy(prisma);
  const midnightAnchorsAligned = await repairMisalignedBillingAnchors();
  // Past dates are real unpaid obligations. Only payment or an applied credit
  // may advance them; reconciliation must not silently grant a free month.
  const pastAnchorsRepaired = 0;
  const anchorsRepaired =
    (await repairPastDueStripeAnchors(now)) + (await repairActiveStripeAnchors());

  // Catch owners whose Stripe period jumped past a month without a paid renewal.
  const skipped = await repairSkippedOwnerPlanBillingCycles(100);

  const holdsRestored = await restoreEligibleBillingHolds(policy, now);

  const candidates = await prisma.salonOwner.findMany({
    where: {
      billingSubscriptions: { none: {} },
      workspaceStanding: "ACTIVE",
      closureRequestedAt: null,
    },
    select: {
      id: true,
      name: true,
      salonName: true,
      email: true,
      createdAt: true,
      referralCreditBalanceMonths: true,
      referralCreditBalanceDays: true,
      ownerSubscriptionNextChargeAt: true,
      stripeSubscriptionStatus: true,
      stripeCurrentPeriodEnd: true,
      workspaceStanding: true,
      workspaceStandingNote: true,
      closureRequestedAt: true,
      ownerSmsPhone: true,
      ownerSmsAlertsEnabled: true,
      ownerSmsPaymentReceivedEnabled: true,
      ownerSmsBillingEnabled: true,
      ownerSmsConsentAt: true,
    },
  });

  const overdueActive = candidates.filter((owner) =>
    shouldPlaceOwnerOnBillingHold(
      owner as OwnerBillingEscalationInput,
      policy,
      now,
    ),
  );

  const alreadyHeld = await prisma.salonOwner.count({
    where: { workspaceStanding: { in: ["PAYMENT_REQUIRED", "SUSPENDED"] } },
  });

  const flagged: string[] = [];
  const errors: { ownerId: string; error: string }[] = [];

  for (const owner of overdueActive) {
    try {
      const note = resolveBillingHoldNote(owner, now);
      const placed = await placeOwnerOnBillingHoldOnce({
        ownerId: owner.id,
        note,
        email: owner.email,
        ownerName: owner.name,
        salonName: owner.salonName,
        smsOwner: owner,
      });
      if (!placed.placed) continue;
      flagged.push(owner.id);
    } catch (e) {
      errors.push({
        ownerId: owner.id,
        error: e instanceof Error ? e.message : "update failed",
      });
    }
  }

  return {
    checked: candidates.length,
    flagged: flagged.length,
    alreadyHeld,
    anchorsRepaired,
    midnightAnchorsAligned,
    pastAnchorsRepaired,
    holdsRestored,
    skippedCyclesChecked: skipped.checked,
    skippedCyclesRepaired: skipped.repaired,
    skippedCyclesCharged: skipped.charged,
    errors: [...errors, ...skipped.errors, ...lifecycle.errors],
    policy: {
      hoursAfterDueForHold: policy.hoursAfterDueForHold,
      daysOnHoldBeforeSuspend: policy.daysOnHoldBeforeSuspend,
    },
  };
}
