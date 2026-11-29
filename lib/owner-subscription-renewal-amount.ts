import {
  amountForBillingInterval,
  normalizeBillingInterval,
  type BillingInterval,
} from "@/lib/billing-interval";
import { PLAN_PRICES } from "@/lib/referral-constants";
import { isOwnerWithinBillingTrial } from "@/lib/owner-subscription-next-charge";

type OwnerRenewalFields = {
  selectedPlan: unknown;
  createdAt: Date;
  foundingDiscountApplied: boolean;
  foundingDiscountPercent: number;
  referralDiscountAmount: number;
  referralCreditBalanceMonths: number;
  ownerSubscriptionNextChargeAt?: Date | null;
};

export function ownerMonthlyAfterDiscounts(owner: OwnerRenewalFields): number {
  const planPrice = PLAN_PRICES[owner.selectedPlan as keyof typeof PLAN_PRICES] ?? PLAN_PRICES.GROWTH;
  const foundingDiscount = owner.foundingDiscountApplied ? owner.foundingDiscountPercent : 0;
  const foundingAmount = (planPrice * foundingDiscount) / 100;
  const referralDiscountAmount = owner.referralDiscountAmount || 0;
  return Math.max(planPrice - foundingAmount - referralDiscountAmount, 0);
}

/** Expected owner renewal charge in USD: $0 during trial, then the discounted monthly plan price. */
export function computeOwnerRenewalAmountUsd(
  owner: OwnerRenewalFields,
  now: Date = new Date(),
): number {
  if (isOwnerWithinBillingTrial(owner.createdAt, now)) return 0;
  return ownerMonthlyAfterDiscounts(owner);
}

/** Expected checkout charge in cents for month or year (after founding/referral discounts). */
export function computeOwnerRenewalAmountCentsForInterval(
  owner: OwnerRenewalFields,
  interval: BillingInterval | string,
  now: Date = new Date(),
): number {
  const monthly = computeOwnerRenewalAmountUsd(owner, now);
  return Math.round(
    amountForBillingInterval(monthly, normalizeBillingInterval(interval)) * 100,
  );
}
