import "server-only";

import type Stripe from "stripe";

type OwnerStripeAnchorFields = {
  id: string;
  createdAt: Date;
  ownerSubscriptionNextChargeAt: Date | null;
  referralCreditBalanceMonths: number;
  stripeSubscriptionId: string | null;
  stripeSubscriptionStatus: string | null;
};

function getSubPeriodEnd(sub: Stripe.Subscription): Date | null {
  const raw = sub.items?.data?.[0]?.current_period_end;
  return typeof raw === "number" ? new Date(raw * 1000) : null;
}

export function stripeSubscriptionRenewsOnFirst(sub: Stripe.Subscription): boolean {
  const periodEnd = getSubPeriodEnd(sub);
  if (!periodEnd) return false;
  return periodEnd.getUTCDate() === 1;
}

type AlignOwnerStripeSubscriptionResult =
  | { ok: true; aligned: false; reason: "no_subscription" | "ineligible_status" | "already_aligned" | "wrong_kind" }
  | { ok: true; aligned: true; anchorIso: string; subscriptionId?: string }
  | { ok: false; error: string };

/**
 * Owner plans bill on the trial-end anniversary, not the 1st.
 * Stripe Checkout with trial_end is already the right shape — do not recreate the sub.
 */
export async function alignOwnerStripeSubscriptionAnchor(
  _stripe: Stripe,
  _owner: OwnerStripeAnchorFields,
): Promise<AlignOwnerStripeSubscriptionResult> {
  return { ok: true, aligned: false, reason: "already_aligned" };
}
