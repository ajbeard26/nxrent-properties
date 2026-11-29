/**
 * Stripe Checkout subscription_data for NXRENT owner plans.
 * During trial, collect a card at $0 via trial_end. After trial, charge the
 * full monthly price and let Stripe renew on that anniversary.
 */
type OwnerPlanCheckoutSubscriptionData = {
  trial_end?: number;
};

export function applyOwnerPlanCheckoutSubscriptionTiming(
  subscriptionData: OwnerPlanCheckoutSubscriptionData,
  input: {
    withinTrial: boolean;
    trialEnd: Date;
  },
): OwnerPlanCheckoutSubscriptionData {
  if (input.withinTrial) {
    subscriptionData.trial_end = Math.floor(input.trialEnd.getTime() / 1000);
  }
  return subscriptionData;
}
