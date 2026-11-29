import { normalizeBillingInterval, type BillingInterval } from "@/lib/billing-interval";
import { paymentAmountMatchesProcessorCents } from "@/lib/payment-settlement-validation";

const DAY_MS = 24 * 60 * 60 * 1000;

type OwnerPlanInvoiceQualifyInput = {
  amountPaidCents: number;
  /** Expected renewal cents for the owner's plan + interval (after discounts). */
  expectedCents: number;
  billingReason?: string | null;
  stripeSubscriptionStatus?: string | null;
  /** Stripe current_period_end after this invoice. */
  periodEnd?: Date | null;
  /** Local next-charge before this invoice. */
  previousNextChargeAt?: Date | null;
  now?: Date;
};

/**
 * True when a paid Stripe invoice should restore workspace standing and advance
 * the local next-bill anchor. Tiny prorations (e.g. $0.78 after coupon sync)
 * must not clear pay hold or roll the due date.
 */
export function isQualifyingOwnerPlanCyclePayment(input: OwnerPlanInvoiceQualifyInput): boolean {
  const amount = Math.round(input.amountPaidCents);
  const expected = Math.round(input.expectedCents);
  if (amount <= 0 || expected <= 0) return false;

  const reason = (input.billingReason ?? "").trim().toLowerCase();
  const status = (input.stripeSubscriptionStatus ?? "").trim().toLowerCase();
  const isCycleReason =
    reason === "subscription_cycle" ||
    reason === "subscription_create" ||
    reason === "subscription";

  // Within $1 of expected list/discounted renewal.
  if (paymentAmountMatchesProcessorCents(expected / 100, amount) || Math.abs(amount - expected) <= 100) {
    if (reason === "subscription_update") {
      // Mid-cycle proration that happens to match full price is rare; still require live status.
      return status === "active" || status === "trialing";
    }
    return true;
  }

  // Cycle invoice paid at least half the expected renewal (founding / partial capture edge).
  const halfExpected = Math.floor(expected * 0.5);
  if (isCycleReason && amount >= halfExpected) return true;

  // Active sub whose period end jumped a full cycle ahead — trust Stripe even if amount differs.
  if ((status === "active" || status === "trialing") && input.periodEnd) {
    const now = input.now ?? new Date();
    const prev = input.previousNextChargeAt;
    const periodEndMs = input.periodEnd.getTime();
    if (periodEndMs <= now.getTime()) return false;
    if (prev) {
      // At least ~20 days past the prior due (covers month) or clearly later than prior due.
      if (periodEndMs >= prev.getTime() + 20 * DAY_MS && amount >= halfExpected) return true;
    } else if (amount >= halfExpected && periodEndMs >= now.getTime() + 20 * DAY_MS) {
      return true;
    }
  }

  return false;
}

export function ownerPlanAdvanceMonths(interval: BillingInterval | string | null | undefined): number {
  return normalizeBillingInterval(interval) === "year" ? 12 : 1;
}
