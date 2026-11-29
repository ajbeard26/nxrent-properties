import {
  alignStoredOwnerBillingAnchor,
  resolveOwnerBillingDueAt,
  type OwnerSubscriptionChargeInput,
} from "@/lib/owner-subscription-next-charge";

type OwnerBillingDueInput = OwnerSubscriptionChargeInput & {
  referralCreditBalanceDays?: number;
};

/**
 * Due date for hold / overdue checks. Day credits extend this date through the
 * grace calculation; they must never roll an unpaid obligation into next month.
 */
export function resolveOwnerBillingDueForEscalation(
  input: OwnerBillingDueInput,
  now: Date = new Date(),
): Date {
  return resolveOwnerBillingDueAt(input, now).at;
}

/** Normalize the stored due date without erasing a past-due obligation. */
export function repairPastOwnerBillingAnchor(
  input: OwnerSubscriptionChargeInput,
  _now: Date = new Date(),
): Date {
  const stored = input.ownerSubscriptionNextChargeAt;
  if (stored) {
    return alignStoredOwnerBillingAnchor(stored, input.createdAt);
  }
  return resolveOwnerBillingDueAt(input).at;
}
