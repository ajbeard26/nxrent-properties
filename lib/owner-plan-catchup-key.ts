import { addBillingMonths, billingDayStart } from "@/lib/owner-subscription-next-charge";

/** One missed renewal. The same owner and last payment share one Stripe catch-up key. */
export function ownerPlanCatchupCycleKey(lastPaidAt: Date | null, now = new Date()): string {
  const next = addBillingMonths(billingDayStart(lastPaidAt ?? now), 1);
  return next.toISOString().slice(0, 10);
}
