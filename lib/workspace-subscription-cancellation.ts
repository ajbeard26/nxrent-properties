import { prisma } from "@/lib/prisma";
import { getPlatformStripe } from "@/lib/stripe-server";
import { ownerContractContext } from "@/lib/owner-billing-lifecycle";
import { recordIntroFromStripeInvoice, reviewLegacyIntroEvidence } from "@/lib/customer-eligibility";

export async function cancelWorkspaceSubscriptions(ownerId: string) {
  const owner = await prisma.salonOwner.findUniqueOrThrow({ where: { id: ownerId } });
  const stripe = await getPlatformStripe({ timeout: 8_000, maxNetworkRetries: 0 });
  // Expire pre-closure checkout before provider inventory; an abandoned purchase
  // must not create a fresh contract after the owner has closed the workspace.
  const checkout = await prisma.ownerBillingCheckout.findUnique({ where: { ownerId } });
  if (checkout?.sessionId) {
    if (!stripe) throw new Error("Platform Stripe is required to expire pending checkout.");
    const session = await stripe.checkout.sessions.retrieve(checkout.sessionId);
    if (session.status === "open") await stripe.checkout.sessions.expire(session.id);
    const confirmed = await stripe.checkout.sessions.retrieve(session.id);
    if (confirmed.status === "open") throw new Error("Pending checkout expiration is not confirmed.");
  }
  if (owner.documentVaultExtraStorageGb > 0 && !owner.stripeCustomerIdPlatform || owner.signPlusActive && !owner.stripeCustomerIdPlatform && !owner.signPlusSubscriptionId) throw new Error("SaaS add-on provider references require reconciliation before closure");
  if (!stripe && (owner.stripeSubscriptionId || owner.stripeCustomerIdPlatform || owner.signPlusSubscriptionId)) throw new Error("Platform Stripe is required to verify cancellation");
  if (stripe && owner.stripeCustomerIdPlatform) {
    for await (const sub of stripe.subscriptions.list({ customer: owner.stripeCustomerIdPlatform, status: "all", limit: 100 })) {
      const mainContract = await ownerContractContext(sub);
      if (sub.metadata.ownerId !== ownerId && mainContract?.metadata.ownerId !== ownerId) continue;
      if (!["canceled", "incomplete_expired"].includes(sub.status)) await stripe.subscriptions.cancel(sub.id, { prorate: false, invoice_now: false });
      const confirmed = await stripe.subscriptions.retrieve(sub.id);
      if (!["canceled", "incomplete_expired"].includes(confirmed.status)) throw new Error("Provider cancellation is not confirmed");
      // Recover actual legacy promotion evidence, rather than treating a signup
      // assignment or mere workspace closure as a redemption.
      if (owner.foundingDiscountApplied && mainContract) {
        for await (const invoice of stripe.invoices.list({ subscription: sub.id, status: "paid", limit: 100 })) {
          await recordIntroFromStripeInvoice(ownerId, invoice, stripe);
        }
      }
    }
  }
  if (stripe) for (const id of [owner.stripeSubscriptionId, owner.signPlusSubscriptionId].filter((v): v is string => !!v)) {
    const sub = await stripe.subscriptions.retrieve(id);
    const customer = typeof sub.customer === "string" ? sub.customer : sub.customer.id;
    if (sub.metadata.ownerId !== ownerId && (!owner.stripeCustomerIdPlatform || customer !== owner.stripeCustomerIdPlatform || sub.metadata.ownerId)) throw new Error("Subscription ownership mismatch during closure");
    if (!["canceled", "incomplete_expired"].includes(sub.status)) await stripe.subscriptions.cancel(id, { prorate: false, invoice_now: false });
    if (!["canceled", "incomplete_expired"].includes((await stripe.subscriptions.retrieve(id)).status)) throw new Error("Subscription still live after cancellation");
  }
  await reviewLegacyIntroEvidence(ownerId);
  await prisma.ownerBillingCheckout.deleteMany({ where: { ownerId } });
}
