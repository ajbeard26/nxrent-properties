import { getPlatformStripe } from "@/lib/stripe-server";
import { prisma } from "@/lib/prisma";

/** Legacy reversible/admin closures stop at the real provider period end.
 * Permanent voluntary closure uses the durable immediate-cancellation workflow.
 * Neither path automatically refunds or creates a catch-up charge. */
export async function scheduleOwnerSubscriptionEndOfPeriod(ownerId: string): Promise<{
  ok: boolean; skipped?: boolean; error?: string; cancelAt: string | null; refundUsd: number; daysLeft: number;
}> {
  const owner = await prisma.salonOwner.findUnique({ where: { id: ownerId }, select: {
    stripeSubscriptionId: true, stripeCustomerIdPlatform: true, signPlusSubscriptionId: true,
  } });
  if (!owner?.stripeSubscriptionId) return { ok: true, skipped: true, cancelAt: null, refundUsd: 0, daysLeft: 0 };
  const stripe = await getPlatformStripe();
  if (!stripe) return { ok: false, error: "Platform Stripe is not configured", cancelAt: null, refundUsd: 0, daysLeft: 0 };
  try {
    let main = await stripe.subscriptions.retrieve(owner.stripeSubscriptionId);
    const ids = new Set([owner.stripeSubscriptionId, ...(owner.signPlusSubscriptionId ? [owner.signPlusSubscriptionId] : [])]);
    if (owner.stripeCustomerIdPlatform) for await (const sub of stripe.subscriptions.list({ customer: owner.stripeCustomerIdPlatform, status: "all", limit: 100 })) {
      if (sub.metadata.ownerId === ownerId) ids.add(sub.id);
    }
    for (const id of ids) {
      const sub = id === main.id ? main : await stripe.subscriptions.retrieve(id);
      const customer = typeof sub.customer === "string" ? sub.customer : sub.customer.id;
      if (sub.metadata.ownerId !== ownerId && (!owner.stripeCustomerIdPlatform || customer !== owner.stripeCustomerIdPlatform || sub.metadata.ownerId)) throw new Error("Subscription ownership mismatch");
      if (!["canceled", "incomplete_expired"].includes(sub.status) && !sub.cancel_at_period_end) {
        const updated = await stripe.subscriptions.update(id, { cancel_at_period_end: true, proration_behavior: "none" });
        if (!updated.cancel_at_period_end) throw new Error("Subscription cancellation schedule is not confirmed");
        if (id === main.id) main = updated;
      }
    }
    const terminal = ["canceled", "incomplete_expired"].includes(main.status);
    await prisma.$transaction(async (tx) => {
      await tx.salonOwner.update({ where: { id: ownerId }, data: { stripeSubscriptionStatus: main.status } });
      if (terminal) await tx.ownerBillingSubscription.updateMany({ where: { ownerId, providerSubscriptionId: main.id }, data: { status: "canceled", providerStatus: main.status, canceledAt: new Date((main.canceled_at ?? main.ended_at ?? Date.now() / 1000) * 1000) } });
    });
    const end = main.items.data[0]?.current_period_end;
    return { ok: true, skipped: terminal, cancelAt: end ? new Date(end * 1000).toISOString() : null, refundUsd: 0, daysLeft: 0 };
  } catch (error) {
    console.error("[legacy-owner-closure-billing]", ownerId, error);
    return { ok: false, error: "Subscription cancellation could not be verified. Try again or contact support.", cancelAt: null, refundUsd: 0, daysLeft: 0 };
  }
}

/** A canceled contract is never restarted. A still-valid end-of-period schedule
 * can be removed within the previously promised legacy reopening window. */
export async function resumeOwnerSubscriptionAfterReactivate(ownerId: string): Promise<{ ok: boolean; skipped?: boolean; error?: string }> {
  const owner = await prisma.salonOwner.findUnique({ where: { id: ownerId }, select: { stripeSubscriptionId: true, stripeSubscriptionStatus: true } });
  if (!owner?.stripeSubscriptionId) {
    if (owner && ["canceled", "incomplete_expired"].includes(owner.stripeSubscriptionStatus ?? "")) await prisma.salonOwner.update({ where: { id: ownerId }, data: { workspaceStanding: "PAYMENT_REQUIRED", workspaceStandingNote: "NXRENT subscription payment recovery: Canceled subscription requires a new paid plan", workspaceStandingSetAt: new Date() } });
    return { ok: true, skipped: true };
  }
  const stripe = await getPlatformStripe();
  if (!stripe) return { ok: false, error: "Platform Stripe is not configured" };
  try {
    const sub = await stripe.subscriptions.retrieve(owner.stripeSubscriptionId);
    const terminal = ["canceled", "incomplete_expired"].includes(sub.status);
    const updated = !terminal && sub.cancel_at_period_end ? await stripe.subscriptions.update(sub.id, { cancel_at_period_end: false, proration_behavior: "none" }) : sub;
    await prisma.$transaction(async (tx) => {
      await tx.salonOwner.update({ where: { id: ownerId }, data: { stripeSubscriptionStatus: updated.status,
        ...(terminal ? { workspaceStanding: "PAYMENT_REQUIRED", workspaceStandingNote: "NXRENT subscription payment recovery: Canceled subscription requires a new paid plan", workspaceStandingSetAt: new Date() } : {}),
      } });
      if (terminal) await tx.ownerBillingSubscription.updateMany({ where: { ownerId, providerSubscriptionId: sub.id }, data: { status: "canceled", providerStatus: sub.status, canceledAt: new Date((sub.canceled_at ?? sub.ended_at ?? Date.now() / 1000) * 1000) } });
    });
    return { ok: true, skipped: terminal || !sub.cancel_at_period_end };
  } catch (error) { console.error("[legacy-owner-reopening]", ownerId, error); return { ok: false, error: "Subscription state could not be verified" }; }
}

/** Attach (or refresh) the forever discount coupon on a live subscription. */
export async function syncOwnerStripeSubscriptionDiscountForOwner(ownerId: string): Promise<{
  ok: boolean;
  skipped?: boolean;
  couponId?: string | null;
  error?: string;
}> {
  const owner = await prisma.salonOwner.findUnique({
    where: { id: ownerId },
    select: {
      id: true,
      selectedPlan: true,
      foundingDiscountApplied: true,
      foundingDiscountPercent: true,
      referralDiscountAmount: true,
      stripeSubscriptionId: true,
      stripeSubscriptionStatus: true,
    },
  });
  if (!owner?.stripeSubscriptionId) return { ok: true, skipped: true };

  const status = owner.stripeSubscriptionStatus?.trim().toLowerCase() ?? "";
  if (!["active", "trialing", "past_due"].includes(status)) {
    return { ok: true, skipped: true };
  }

  const stripe = await getPlatformStripe();
  if (!stripe) return { ok: false, error: "Stripe not configured" };

  const { syncOwnerStripeSubscriptionDiscount } = await import("@/lib/owner-stripe-checkout-discount");
  const result = await syncOwnerStripeSubscriptionDiscount(stripe, owner);
  return result;
}
