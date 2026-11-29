import { createHmac } from "node:crypto";
import type Stripe from "stripe";
import { prisma } from "@/lib/prisma";
import { retainUntil, FORMER_CUSTOMER_RETENTION_DAYS, paidInvoiceRedeemsIntro } from "@/lib/customer-eligibility-policy";

export function customerEmailHash(email: string) {
  const secret = process.env.NXRENT_CUSTOMER_IDENTITY_KEY || process.env.AUTH_SECRET;
  if (!secret) throw new Error("Customer identity matching key is not configured");
  return createHmac("sha256", secret).update(email.trim().toLowerCase()).digest("hex");
}

/** Only an authenticated, verified identity may claim an eligibility record. */
export async function verifiedCustomerEligibility(userId: string) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  const identity = await prisma.customerEligibility.findFirst({ where: { authUserId: user.id, expiresAt: { gt: new Date() } }, orderBy: { introRedeemedAt: { sort: "desc", nulls: "last" } } });
  if (identity) return identity;
  if (!user.ownerEmailVerifiedAt) {
    const existing = await prisma.customerEligibility.findFirst({ where: { authUserId: user.id } });
    if (existing) return existing;
    throw new Error("Verify your email before creating a workspace");
  }
  const emailHash = customerEmailHash(user.email);
  const now = new Date();
  return prisma.customerEligibility.upsert({ where: { emailHash },
    create: { emailHash, authUserId: user.id, expiresAt: retainUntil(now, FORMER_CUSTOMER_RETENTION_DAYS) },
    update: { authUserId: user.id },
  });
}

/** Assignment of a promotion is not redemption: require an actual discounted paid invoice. */
async function recordIntroductoryRedemption(ownerId: string, discountedPaidInvoice: boolean, paidAt: Date) {
  if (!discountedPaidInvoice) return;
  const owner = await prisma.salonOwner.findUnique({ where: { id: ownerId }, include: { user: true } });
  if (!owner?.foundingDiscountApplied || !owner.user || !owner.user.ownerEmailVerifiedAt && !owner.user.googleSub) return;
  const eligibility = await verifiedCustomerEligibility(owner.user.id);
  await prisma.customerEligibility.update({ where: { id: eligibility.id }, data: {
    introRedeemedAt: eligibility.introRedeemedAt ?? paidAt,
    requiresReview: false,
    providerCustomerId: owner.stripeCustomerIdPlatform,
    expiresAt: new Date(Math.max(eligibility.expiresAt.getTime(), retainUntil(paidAt, FORMER_CUSTOMER_RETENTION_DAYS).getTime())),
  } });
}

/** Legacy one-time checkout embedded the discount in its line-item price, so
 * assignment alone cannot prove redemption. Preserve ambiguity for review. */
export async function reviewLegacyIntroEvidence(ownerId: string) {
  const owner = await prisma.salonOwner.findUnique({ where: { id: ownerId } });
  if (!owner?.foundingDiscountApplied || !owner.userId) return;
  if (!await prisma.nxrentPlanPayment.count({ where: { ownerId, source: "checkout_one_time", amountCents: { gt: 0 } } })) return;
  const eligibility = await verifiedCustomerEligibility(owner.userId);
  if (!eligibility.introRedeemedAt) await prisma.customerEligibility.update({ where: { id: eligibility.id }, data: { requiresReview: true } });
}

export async function recordIntroFromStripeInvoice(ownerId: string, invoice: Stripe.Invoice, stripe: Stripe) {
  if (invoice.status !== "paid" || !(invoice.total_discount_amounts ?? []).some((d) => d.amount > 0)) return;
  const owner = await prisma.salonOwner.findUnique({ where: { id: ownerId }, select: { foundingDiscountApplied: true } });
  if (!owner?.foundingDiscountApplied) return;
  const expanded = await stripe.invoices.retrieve(invoice.id, { expand: ["total_discount_amounts.discount"] });
  for (const applied of expanded.total_discount_amounts ?? []) {
    if (typeof applied.discount === "string") throw new Error("Promotion redemption evidence could not be expanded");
    const source = applied.discount.source.coupon;
    const coupon = typeof source === "string" ? await stripe.coupons.retrieve(source) : source;
    if (paidInvoiceRedeemsIntro({ foundingAssigned: true, paid: expanded.status === "paid", couponPercent: coupon?.percent_off ?? 0, discountAmount: applied.amount })) {
      await recordIntroductoryRedemption(ownerId, true, new Date((invoice.status_transitions.paid_at ?? invoice.created) * 1000));
      return;
    }
  }
}
