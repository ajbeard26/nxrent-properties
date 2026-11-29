import { randomUUID } from "node:crypto";
import type Stripe from "stripe";
import { prisma } from "@/lib/prisma";
import { getStripePlanPriceIds, getPriceIdForPlan } from "@/lib/stripe-plan-prices";
import { ensureOwnerStripeDiscountCoupon } from "@/lib/owner-stripe-checkout-discount";
import { isOwnerWithinBillingTrial, ownerBillingTrialEndsAt } from "@/lib/owner-subscription-next-charge";
import type { BillingInterval } from "@/lib/billing-interval";
import { ownerCheckoutTiming, ownerInvoiceSubscriptionId } from "@/lib/owner-billing-lifecycle-policy";
import { verifiedCustomerEligibility, recordIntroFromStripeInvoice, reviewLegacyIntroEvidence } from "@/lib/customer-eligibility";
import { introductoryPromotionBlocked } from "@/lib/customer-eligibility-policy";
import { ownerContractContext } from "@/lib/owner-billing-lifecycle";

export async function ownerOutstandingBalancePolicy() {
  const config = await prisma.systemConfig.findUnique({ where: { key: "platform.owner_billing.outstanding_balance_policy" } });
  return config?.value === "separate_balance" ? "separate_balance" : "block_until_settled";
}

/** Only subscriptions; never route canceled owners into a legacy one-time renewal. */
export async function createOwnerBillingCheckout(input: {
  ownerId: string; actorUserId: string; stripe: Stripe; interval: BillingInterval; origin: string;
  successPath: string; cancelPath: string; balanceAccepted: boolean;
}) {
  const { stripe } = input;
  const owner = await prisma.salonOwner.findUniqueOrThrow({ where: { id: input.ownerId } });
  if (owner.closureRequestedAt) {
    if (owner.userId !== input.actorUserId) throw new Error("Only the original primary owner can purchase a plan to reopen this workspace.");
    const closure = await prisma.workspaceClosureRecord.findUnique({ where: { activeOwnerId: owner.id } });
    if (owner.closureReason !== "VOLUNTARY_OWNER_REQUESTED" || closure?.status !== "closed" || !closure.billingVerifiedAt ||
      await prisma.workspaceClosureJob.findUnique({ where: { ownerId: owner.id }, select: { id: true } })) throw new Error("Closure cancellation must be verified before starting a new paid subscription.");
  }
  let customerId = owner.stripeCustomerIdPlatform;
  if (!customerId) {
    const customer = await stripe.customers.create({ email: owner.email, metadata: { ownerId: owner.id, kind: "nxrent_owner" } }, { idempotencyKey: `owner-customer:${owner.id}` });
    customerId = customer.id;
    await prisma.salonOwner.update({ where: { id: owner.id }, data: { stripeCustomerIdPlatform: customerId } });
  }
  const current = await prisma.ownerBillingSubscription.findUnique({ where: { currentOwnerId: owner.id } });
  const canceled = owner.returningCustomer || !!current?.canceledAt || ["canceled", "incomplete_expired"].includes(owner.stripeSubscriptionStatus ?? "");
  const ownedSubscriptionIds = new Set<string>();
  const historicalSubscriptions: string[] = [];
  const previous = owner.userId ? await prisma.formerCustomer.findMany({ where: { authUserId: owner.userId }, select: { previousWorkspaceId: true } }) : [];
  const ownedOwnerIds = new Set([owner.id, ...previous.map((p) => p.previousWorkspaceId)]);
  // Exhaust pagination. Add-ons are separate contracts and must never block or be canceled here.
  for await (const raw of stripe.subscriptions.list({ customer: customerId, status: "all", limit: 100 })) {
    const sub = await ownerContractContext(raw);
    if (!sub || !ownedOwnerIds.has(sub.metadata.ownerId)) continue;
    ownedSubscriptionIds.add(sub.id);
    if (["canceled", "incomplete_expired"].includes(sub.status)) { if (sub.metadata.ownerId === owner.id) historicalSubscriptions.push(sub.id); continue; }
    const invoices = await stripe.invoices.list({ subscription: sub.id, status: "open", limit: 100 });
    const payable = invoices.data.find((i) => i.hosted_invoice_url && i.amount_remaining > 0);
    if (payable) return { url: payable.hosted_invoice_url!, mode: "invoice" };
    throw new Error("Your current Stripe subscription is still open. Manage it in the billing portal before starting another subscription.");
  }
  if (canceled && owner.foundingDiscountApplied) {
    for (const id of historicalSubscriptions) {
      const paid = await stripe.invoices.list({ subscription: id, status: "paid", limit: 1 });
      if (paid.data[0]) await recordIntroFromStripeInvoice(owner.id, paid.data[0], stripe);
    }
  }
  if (canceled) await reviewLegacyIntroEvidence(owner.id);
  const eligibility = owner.userId ? await verifiedCustomerEligibility(owner.userId) : null;
  const introBlocked = canceled && introductoryPromotionBlocked(eligibility, new Date());
  const policy = await ownerOutstandingBalancePolicy();
  let debt = 0;
  for await (const invoice of stripe.invoices.list({ customer: customerId, limit: 100 })) {
    const subscriptionId = ownerInvoiceSubscriptionId(invoice);
    const ownerPlanInvoice = !!subscriptionId && ownedSubscriptionIds.has(subscriptionId) ||
      invoice.metadata?.kind === "nxrent_owner_catchup" && invoice.metadata?.ownerId === owner.id;
    if (ownerPlanInvoice && (invoice.status === "open" || invoice.status === "uncollectible") && invoice.amount_remaining > 0) debt += invoice.amount_remaining;
  }
  if (canceled && debt > 0 && policy === "block_until_settled") throw new Error("Your previous invoices remain unpaid. Settle them in the billing portal before purchasing a new plan. Paying an old invoice does not restart your canceled subscription.");
  if (canceled && debt > 0 && !input.balanceAccepted) throw new Error("Acknowledge the outstanding balance policy before checkout. Previous unpaid invoices remain separately owed and are not included in this purchase.");
  if (canceled) {
    const customer = await stripe.customers.retrieve(customerId);
    const pending = await stripe.invoiceItems.list({ customer: customerId, pending: true, limit: 1 });
    if (customer.deleted || customer.balance > 0 || pending.data.length > 0) {
      throw new Error("Your Stripe account has a pending balance adjustment. Contact support to review it before starting a new plan; this checkout will not collect previous balances.");
    }
  }
  const ids = await getStripePlanPriceIds(input.interval);
  const price = ids && getPriceIdForPlan(ids, owner.selectedPlan);
  if (!price) throw new Error("A recurring Stripe Price ID is required for this plan and billing frequency. Contact support.");
  const reservation = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "SalonOwner" WHERE id = ${owner.id} FOR UPDATE`;
    const previous = await tx.ownerBillingCheckout.findUnique({ where: { ownerId: owner.id } });
    if (previous && previous.expiresAt > new Date()) {
      if (previous.planId !== owner.selectedPlan || previous.interval !== input.interval) throw new Error("A checkout is already in progress for another plan. Finish or expire that checkout before switching.");
      return previous;
    }
    return tx.ownerBillingCheckout.upsert({ where: { ownerId: owner.id }, create: {
      ownerId: owner.id, attemptKey: randomUUID(), planId: owner.selectedPlan, interval: input.interval,
      expiresAt: new Date(Date.now() + 60 * 60_000),
    }, update: { attemptKey: randomUUID(), planId: owner.selectedPlan, interval: input.interval,
      sessionId: null, url: null, expiresAt: new Date(Date.now() + 60 * 60_000) } });
  });
  if (reservation.sessionId) {
    const session = await stripe.checkout.sessions.retrieve(reservation.sessionId);
    if (session.status === "open" && session.url) return { url: session.url, mode: "subscription" };
    throw new Error("Checkout has completed or expired. Refresh billing to reconcile your subscription.");
  }
  const discountOwner = introBlocked ? { ...owner, foundingDiscountApplied: false, foundingDiscountPercent: 0 } : owner;
  const coupon = await ensureOwnerStripeDiscountCoupon(stripe, discountOwner);
  if (!coupon && (discountOwner.foundingDiscountApplied || discountOwner.referralDiscountAmount > 0)) throw new Error("Your discount could not be applied; contact support before checkout.");
  const metadata = { ownerId: owner.id, kind: "nxrent_owner_subscription", ownerPlan: owner.selectedPlan,
    billingInterval: input.interval, reactivation: canceled ? "true" : "false", outstandingBalancePolicy: policy,
    introductoryPromotionApplied: discountOwner.foundingDiscountApplied ? "true" : "false" };
  const session = await stripe.checkout.sessions.create({ mode: "subscription", customer: customerId,
    line_items: [{ price, quantity: 1 }], payment_method_collection: "always",
    metadata, subscription_data: { metadata,
      ...ownerCheckoutTiming({ canceled, withinTrial: isOwnerWithinBillingTrial(owner.createdAt), trialEnd: ownerBillingTrialEndsAt(owner.createdAt) }),
    },
    ...(coupon ? { discounts: [{ coupon }] } : !introBlocked && !owner.returningCustomer ? { allow_promotion_codes: true } : {}),
    expires_at: Math.floor(reservation.expiresAt.getTime() / 1000),
    success_url: input.origin + input.successPath, cancel_url: input.origin + input.cancelPath,
    custom_text: { submit: { message: canceled ? "This purchase starts a new subscription and billing anniversary. Previous unpaid invoices remain separately owed; no old balance is charged or waived by this purchase." : "Your subscription is billed by NXRENT. Manage your subscription from workspace billing." } },
  }, { idempotencyKey: `owner-checkout:${reservation.attemptKey}` });
  if (!session.url) throw new Error("Stripe did not return a checkout URL");
  await prisma.ownerBillingCheckout.update({ where: { ownerId: owner.id }, data: { sessionId: session.id, url: session.url } });
  return { url: session.url, mode: "subscription" };
}
