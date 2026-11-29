import type Stripe from "stripe";
import { prisma } from "@/lib/prisma";
import {
  amountForBillingInterval,
  normalizeBillingInterval,
  type BillingInterval,
} from "@/lib/billing-interval";
import {
  sendOwnerSubscriptionPaymentReceiptEmail,
  sendOwnerWorkspaceRestoredEmail,
} from "@/lib/email";
import { isRestorableAutoPaymentStanding } from "@/lib/owner-billing-standing-constants";
import {
  addBillingMonths,
  billingDayStart,
} from "@/lib/owner-subscription-next-charge";
import { computeOwnerRenewalAmountUsd } from "@/lib/owner-subscription-renewal-amount";
import { paymentAmountMatchesProcessorCents } from "@/lib/payment-settlement-validation";
import { recordNxrentPlanPayment } from "@/lib/record-nxrent-plan-payment";
import { stripeExpandableId } from "@/lib/stripe-invoice-helpers";

type ApplyOwnerRenewalCheckoutResult =
  | { ok: true; ownerId: string; nextChargeAt: Date; restored: boolean; amountCents: number }
  | { ok: false; reason: string };

/**
 * Apply a paid one-time NXRENT plan Checkout session (`owner_subscription_renewal`).
 * Honors monthly vs yearly amount and advances the next bill by 1 or 12 months.
 */
export async function applyOwnerSubscriptionRenewalCheckout(
  session: Stripe.Checkout.Session,
): Promise<ApplyOwnerRenewalCheckoutResult> {
  const ownerId = String(session.metadata?.ownerId || "").trim();
  if (!ownerId) return { ok: false, reason: "missing_owner" };
  if (session.payment_status !== "paid") return { ok: false, reason: "not_paid" };

  const interval = normalizeBillingInterval(
    session.metadata?.billingInterval ?? session.metadata?.interval,
  );

  const owner = await prisma.salonOwner.findUnique({
    where: { id: ownerId },
    select: {
      id: true,
      name: true,
      email: true,
      salonName: true,
      selectedPlan: true,
      createdAt: true,
      foundingDiscountApplied: true,
      foundingDiscountPercent: true,
      referralDiscountAmount: true,
      referralCreditBalanceMonths: true,
      ownerSubscriptionNextChargeAt: true,
      billingInterval: true,
      workspaceStanding: true,
      workspaceStandingNote: true,
      closureRequestedAt: true,
      user: { select: { email: true } },
    },
  });
  if (!owner) return { ok: false, reason: "owner_not_found" };
  const managed = await prisma.ownerBillingSubscription.findFirst({ where: { ownerId } });
  if (managed || owner.closureRequestedAt) {
    // A late legacy Checkout is cash history, never a new subscription or cycle.
    await recordNxrentPlanPayment({ ownerId, amountCents: session.amount_total ?? 0, currency: session.currency,
      plan: owner.selectedPlan, source: "checkout_one_time", billingReason: "legacy_checkout_after_lifecycle",
      stripeCheckoutSessionId: session.id, stripePaymentIntentId: stripeExpandableId(session.payment_intent),
      stripeCustomerId: stripeExpandableId(session.customer), salonNameSnapshot: owner.salonName,
      ownerName: owner.name, ownerEmail: owner.email, paidAt: new Date() });
    return { ok: false, reason: "legacy_payment_recorded_requires_reconciliation" };
  }

  const monthlyUsd = computeOwnerRenewalAmountUsd(owner);
  const expectedCents = Math.round(amountForBillingInterval(monthlyUsd, interval) * 100);
  const paidCents = session.amount_total ?? 0;
  if (
    expectedCents <= 0 ||
    paidCents <= 0 ||
    !paymentAmountMatchesProcessorCents(expectedCents / 100, paidCents)
  ) {
    return {
      ok: false,
      reason: `amount_mismatch expected=${expectedCents} paid=${paidCents} interval=${interval}`,
    };
  }

  const paidBillDue = owner.ownerSubscriptionNextChargeAt ?? new Date();
  const months = interval === "year" ? 12 : 1;
  const next = billingDayStart(addBillingMonths(paidBillDue, months));

  const restorable =
    !owner.closureRequestedAt &&
    isRestorableAutoPaymentStanding(owner.workspaceStanding, owner.workspaceStandingNote);

  const updateData: {
    ownerSubscriptionNextChargeAt: Date;
    billingInterval: BillingInterval;
    workspaceStanding?: "ACTIVE";
    workspaceStandingNote?: null;
    workspaceStandingSetAt?: Date;
  } = {
    ownerSubscriptionNextChargeAt: next,
    billingInterval: interval,
  };

  if (restorable) {
    updateData.workspaceStanding = "ACTIVE";
    updateData.workspaceStandingNote = null;
    updateData.workspaceStandingSetAt = new Date();
  }

  await prisma.salonOwner.update({
    where: { id: ownerId },
    data: updateData,
  });

  void recordNxrentPlanPayment({
    ownerId,
    amountCents: paidCents,
    plan: owner.selectedPlan,
    source: "checkout_one_time",
    billingReason: "checkout_one_time",
    stripeCheckoutSessionId: session.id,
    stripePaymentIntentId: stripeExpandableId(session.payment_intent),
    stripeCustomerId: stripeExpandableId(session.customer),
    salonNameSnapshot: owner.salonName,
    ownerName: owner.name,
    ownerEmail: owner.email || owner.user?.email,
    paidAt: new Date(),
  }).catch((e) => {
    console.error(`[owner-renewal-checkout] nxrent payment record owner=${ownerId}`, e);
  });

  const receiptTo = owner.user?.email?.trim() || owner.email?.trim();
  if (receiptTo) {
    void sendOwnerSubscriptionPaymentReceiptEmail({
      to: receiptTo,
      ownerName: owner.name ?? "there",
      salonName: owner.salonName ?? "your workspace",
      planLabel: String(owner.selectedPlan || "GROWTH"),
      amountUsd: paidCents / 100,
      paidAt: new Date(),
      nextBillDate: next,
      ownerId,
    }).catch(() => {});
  }

  if (restorable && receiptTo) {
    void sendOwnerWorkspaceRestoredEmail({
      to: receiptTo,
      ownerName: owner.name ?? "there",
      salonName: owner.salonName ?? "your workspace",
      previousStanding:
        owner.workspaceStanding === "SUSPENDED" ? "SUSPENDED" : "PAYMENT_REQUIRED",
      ownerId,
    }).catch(() => {});
  }

  return {
    ok: true,
    ownerId,
    nextChargeAt: next,
    restored: restorable,
    amountCents: paidCents,
  };
}
