type SmsPlanAccessOwner = {
  billingInterval?: string | null;
  stripeSubscriptionId?: string | null;
  stripeSubscriptionStatus?: string | null;
  referralCreditRedeemedMonths?: number | null;
  ownerSubscriptionNextChargeAt?: Date | null;
  workspaceStanding?: "ACTIVE" | "PAYMENT_REQUIRED" | "SUSPENDED" | null;
};

export function ownerHasPaidSmsAccess(
  owner: Pick<
    SmsPlanAccessOwner,
    | "billingInterval"
    | "stripeSubscriptionId"
    | "stripeSubscriptionStatus"
    | "ownerSubscriptionNextChargeAt"
    | "workspaceStanding"
  >,
  now: Date = new Date(),
): boolean {
  const status = owner.stripeSubscriptionStatus?.trim().toLowerCase() || "";
  const hasPaidStripeSubscription = Boolean(
    owner.stripeSubscriptionId?.trim() &&
      status &&
      !["canceled", "incomplete", "incomplete_expired", "unpaid"].includes(status),
  );
  if (hasPaidStripeSubscription) return true;

  // Paid-through without a live Stripe subscription id (annual Checkout,
  // admin-advanced next charge, etc.). Callers must load nextChargeAt + standing.
  return Boolean(
    owner.workspaceStanding === "ACTIVE" &&
      owner.ownerSubscriptionNextChargeAt &&
      owner.ownerSubscriptionNextChargeAt.getTime() > now.getTime(),
  );
}

/** A redeemed free month covers the plan until its advanced next-charge date. */
export function ownerHasAppliedCreditSmsAccess(
  owner: Pick<
    SmsPlanAccessOwner,
    "referralCreditRedeemedMonths" | "ownerSubscriptionNextChargeAt" | "workspaceStanding"
  >,
  now: Date = new Date(),
): boolean {
  return Boolean(
    owner.workspaceStanding === "ACTIVE" &&
      (owner.referralCreditRedeemedMonths ?? 0) > 0 &&
      owner.ownerSubscriptionNextChargeAt &&
      owner.ownerSubscriptionNextChargeAt.getTime() > now.getTime(),
  );
}
