import type { OwnerWorkspaceStanding } from "@/generated/prisma/client";
import type { OwnerBillingEscalationPolicy } from "@/lib/owner-billing-escalation-policy";
import { ownerBillingHoldThresholdAt } from "@/lib/owner-billing-escalation-policy";
import {
  AUTO_BILLING_HOLD_NOTE,
  OVERDUE_SUBSCRIPTION_HOLD_NOTE,
  STRIPE_PAYMENT_FAILED_HOLD_NOTE,
  isAutoEscalatablePaymentHold,
  isRestorableAutoPaymentStanding,
} from "@/lib/owner-billing-standing-constants";
import {
  isOwnerWithinBillingTrial,
  resolveOwnerNextSubscriptionCharge,
  type OwnerSubscriptionChargeInput,
} from "@/lib/owner-subscription-next-charge";
import { ownerBillingDueWithGraceDays } from "@/lib/owner-billing-grace";
import { resolveOwnerBillingDueForEscalation } from "@/lib/owner-billing-due";

export { OVERDUE_SUBSCRIPTION_HOLD_NOTE };

const STRIPE_DELINQUENT_STATUSES = new Set(["past_due", "unpaid"]);

/** Stripe subscription still owes NXRENT plan payment — do not auto-restore to ACTIVE. */
export function isOwnerStripeSubscriptionDelinquent(
  stripeSubscriptionStatus: string | null | undefined,
): boolean {
  const normalized = stripeSubscriptionStatus?.trim().toLowerCase();
  if (!normalized) return false;
  return STRIPE_DELINQUENT_STATUSES.has(normalized);
}

export type OwnerBillingEscalationInput = OwnerSubscriptionChargeInput & {
  referralCreditBalanceMonths: number;
  referralCreditBalanceDays?: number;
  stripeSubscriptionStatus?: string | null;
  /** Live Stripe current_period_end. Holds wait for this when the sub is still active. */
  stripeCurrentPeriodEnd?: Date | null;
  workspaceStanding: OwnerWorkspaceStanding;
  workspaceStandingNote: string | null;
  workspaceStandingSetAt?: Date | null;
};

/** Free months banked in the wallet. They do not cover a renewal until redeemed. */
export function hasReferralCreditCoverage(
  input: OwnerSubscriptionChargeInput & { referralCreditBalanceMonths: number },
  now: Date = new Date(),
): boolean {
  void input;
  void now;
  return false;
}

/** Owner owes an NXRENT plan charge (past trial; credits expired; due date reached). */
function isOwnerSubscriptionBillable(
  input: Pick<
    OwnerBillingEscalationInput,
    | "createdAt"
    | "referralCreditBalanceMonths"
    | "referralCreditBalanceDays"
    | "ownerSubscriptionNextChargeAt"
    | "stripeSubscriptionStatus"
  >,
  now: Date = new Date(),
): boolean {
  if (isOwnerWithinBillingTrial(input.createdAt, now)) return false;

  const dueAt = resolveOwnerBillingDueForEscalation(input, now);
  const effectiveDue = ownerBillingDueWithGraceDays(dueAt, input.referralCreditBalanceDays ?? 0);
  return now.getTime() >= effectiveDue.getTime();
}

/** Active/trialing Stripe period has not ended, so the renewal has not been invoiced yet. */
function activeStripePeriodStillOpen(
  input: Pick<OwnerBillingEscalationInput, "stripeSubscriptionStatus" | "stripeCurrentPeriodEnd">,
  now: Date,
): boolean {
  const status = input.stripeSubscriptionStatus?.trim().toLowerCase() ?? "";
  if (status !== "active" && status !== "trialing") return false;
  const periodEnd = input.stripeCurrentPeriodEnd;
  if (!periodEnd) return false;
  return periodEnd.getTime() > now.getTime();
}

/** Due date has passed and the configured post-due window for billing hold has elapsed. */
function isOwnerPastDueForBillingHold(
  input: OwnerBillingEscalationInput,
  policy: OwnerBillingEscalationPolicy,
  now: Date = new Date(),
): boolean {
  if (activeStripePeriodStillOpen(input, now)) return false;
  if (!isOwnerSubscriptionBillable(input, now)) return false;
  const dueAt = resolveOwnerBillingDueForEscalation(input, now);
  const effectiveDue = ownerBillingDueWithGraceDays(dueAt, input.referralCreditBalanceDays ?? 0);
  const holdAt = ownerBillingHoldThresholdAt(effectiveDue, policy.hoursAfterDueForHold);
  return now.getTime() >= holdAt.getTime();
}

/** PAYMENT_REQUIRED from automated billing (eligible for suspend cron). */
export function isOwnerEligibleForHoldEscalation(
  input: Pick<
    OwnerBillingEscalationInput,
    "workspaceStanding" | "workspaceStandingNote" | "workspaceStandingSetAt"
  >,
  policy: OwnerBillingEscalationPolicy,
  now: Date = new Date(),
): boolean {
  if (input.workspaceStanding !== "PAYMENT_REQUIRED") return false;
  if (!isAutoEscalatablePaymentHold(input.workspaceStanding, input.workspaceStandingNote)) {
    return false;
  }
  const setAt = input.workspaceStandingSetAt;
  if (!setAt) return false;
  const suspendAt = new Date(
    setAt.getTime() + policy.daysOnHoldBeforeSuspend * 24 * 60 * 60 * 1000,
  );
  return now.getTime() >= suspendAt.getTime();
}

export function resolveBillingHoldNote(
  input: OwnerSubscriptionChargeInput & { stripeSubscriptionStatus?: string | null },
  now: Date = new Date(),
): string {
  if (isOwnerStripeSubscriptionDelinquent(input.stripeSubscriptionStatus)) {
    return STRIPE_PAYMENT_FAILED_HOLD_NOTE;
  }
  const { isEstimated } = resolveOwnerNextSubscriptionCharge(input, now);
  if (isEstimated && input.ownerSubscriptionNextChargeAt === null) {
    return AUTO_BILLING_HOLD_NOTE;
  }
  return OVERDUE_SUBSCRIPTION_HOLD_NOTE;
}

export function shouldRestoreOwnerFromAutoBillingHold(
  input: OwnerBillingEscalationInput,
  policy: OwnerBillingEscalationPolicy,
  now: Date = new Date(),
): boolean {
  if (
    !isRestorableAutoPaymentStanding(
      input.workspaceStanding,
      input.workspaceStandingNote,
    )
  ) {
    return false;
  }
  if (isOwnerStripeSubscriptionDelinquent(input.stripeSubscriptionStatus)) {
    return false;
  }
  return !isOwnerPastDueForBillingHold(input, policy, now);
}

export function shouldPlaceOwnerOnBillingHold(
  input: OwnerBillingEscalationInput,
  policy: OwnerBillingEscalationPolicy,
  now: Date = new Date(),
): boolean {
  // Stripe already reported a failed / unpaid renewal — hold immediately.
  // Calendar overdue (no Stripe delinquency yet) still uses the post-due grace window.
  if (
    !isOwnerWithinBillingTrial(input.createdAt, now) &&
    isOwnerStripeSubscriptionDelinquent(input.stripeSubscriptionStatus)
  ) {
    return true;
  }
  return isOwnerPastDueForBillingHold(input, policy, now);
}
