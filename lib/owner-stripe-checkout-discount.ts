import { PLAN_PRICES } from "@/lib/referral-constants";
import type Stripe from "stripe";

type OwnerDiscountFields = {
  id: string;
  selectedPlan: unknown;
  foundingDiscountApplied: boolean;
  foundingDiscountPercent: number;
  referralDiscountAmount: number;
};

function ownerPlanListPriceUsd(selectedPlan: unknown): number {
  return PLAN_PRICES[selectedPlan as keyof typeof PLAN_PRICES] ?? PLAN_PRICES.GROWTH;
}

/** Monthly USD off the list plan price (founding % + referral signup credit). */
function ownerMonthlyDiscountUsd(owner: OwnerDiscountFields): number {
  const planPrice = ownerPlanListPriceUsd(owner.selectedPlan);
  const foundingAmount = owner.foundingDiscountApplied
    ? (planPrice * owner.foundingDiscountPercent) / 100
    : 0;
  const referralAmount = owner.referralDiscountAmount || 0;
  return Math.round(Math.min(planPrice, foundingAmount + referralAmount) * 100) / 100;
}

/** Expected recurring monthly charge after all owner discounts. */
export function ownerDiscountedMonthlyUsd(owner: OwnerDiscountFields): number {
  return Math.max(0, ownerPlanListPriceUsd(owner.selectedPlan) - ownerMonthlyDiscountUsd(owner));
}

/** Effective percent off list price — scales to prorated and full-month invoices. */
function ownerEffectiveDiscountPercent(owner: OwnerDiscountFields): number {
  const planPrice = ownerPlanListPriceUsd(owner.selectedPlan);
  const discountUsd = ownerMonthlyDiscountUsd(owner);
  if (planPrice <= 0 || discountUsd <= 0) return 0;
  return Math.min(100, Math.round((discountUsd / planPrice) * 10000) / 100);
}

/**
 * Stripe coupons are immutable — embed the discount basis in the id so plan/discount
 * changes create a fresh coupon instead of reusing a stale rate.
 */
export async function ensureOwnerStripeDiscountCoupon(
  stripe: Stripe,
  owner: OwnerDiscountFields,
): Promise<string | null> {
  const percentOff = ownerEffectiveDiscountPercent(owner);
  if (percentOff <= 0) return null;

  const couponKey = String(Math.round(percentOff * 100));
  const couponId = `nxrent-owner-disc-${owner.id}-p${couponKey}`;

  try {
    await stripe.coupons.retrieve(couponId);
    return couponId;
  } catch {
    const coupon = await stripe.coupons.create({
      id: couponId,
      percent_off: percentOff,
      duration: "forever",
      name: "NXRENT plan discounts",
      metadata: {
        ownerId: owner.id,
        kind: "owner_plan_discount",
      },
    });
    return coupon.id;
  }
}

/** Attach the forever discount coupon to a live Stripe subscription (repair / plan change). */
export async function syncOwnerStripeSubscriptionDiscount(
  stripe: Stripe,
  owner: OwnerDiscountFields & { stripeSubscriptionId: string | null },
): Promise<{ ok: boolean; couponId: string | null; error?: string }> {
  const subId = owner.stripeSubscriptionId?.trim();
  if (!subId) return { ok: true, couponId: null };

  try {
    const couponId = await ensureOwnerStripeDiscountCoupon(stripe, owner);
    const sub = await stripe.subscriptions.retrieve(subId, {
      expand: ["discounts"],
    });
    const existingIds = (sub.discounts || [])
      .map((d) => {
        if (typeof d === "string") return d;
        const c = d.source?.coupon;
        return typeof c === "string" ? c : c?.id ?? null;
      })
      .filter((id): id is string => Boolean(id));

    if (!couponId) {
      if (existingIds.length) {
        await stripe.subscriptions.update(subId, {
          discounts: [],
          proration_behavior: "none",
        });
      }
      return { ok: true, couponId: null };
    }
    if (existingIds.includes(couponId) && existingIds.length === 1) {
      return { ok: true, couponId };
    }

    await stripe.subscriptions.update(subId, {
      discounts: [{ coupon: couponId }],
      // Coupon attach must not mint mid-cycle proration invoices (e.g. $0.78).
      proration_behavior: "none",
    });
    return { ok: true, couponId };
  } catch (e) {
    console.error("syncOwnerStripeSubscriptionDiscount failed", owner.id, e);
    return {
      ok: false,
      couponId: null,
      error: e instanceof Error ? e.message : "Could not sync plan discount",
    };
  }
}
