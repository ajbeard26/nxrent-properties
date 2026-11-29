import Stripe from "stripe";
import type { OwnerPaymentMode } from "@/lib/payment-options";

export type TenantCheckoutStripeOwner = {
  paymentMode: OwnerPaymentMode | string | null;
  acceptStripePayments: boolean;
  stripePublishableKey: string | null;
  stripeSecretKey: string | null;
  stripeConnectAccountId: string | null;
  stripeConnectChargesEnabled: boolean;
  stripeConnectPayoutsEnabled: boolean;
};

type TenantCheckoutStripeContext =
  | {
      ok: true;
      stripe: Stripe;
      publishableKey: string;
      account: "owner";
    }
  | { ok: false; status: number; error: string };

function ownerStripeReady(owner: TenantCheckoutStripeOwner): boolean {
  return Boolean(owner.stripePublishableKey?.trim() && owner.stripeSecretKey?.trim());
}

/**
 * Renter invoice checkout always uses the salon owner's connected Stripe account.
 * NXRENT's platform Stripe account is reserved for NXRENT plan subscriptions.
 */
export async function resolveTenantCheckoutStripe(
  owner: TenantCheckoutStripeOwner,
): Promise<TenantCheckoutStripeContext> {
  // PLATFORM_COLLECT is retired; leftover DB rows still use owner-direct keys when present.
  if (owner.acceptStripePayments && ownerStripeReady(owner)) {
    return {
      ok: true,
      stripe: new Stripe(owner.stripeSecretKey!.trim()),
      publishableKey: owner.stripePublishableKey!.trim(),
      account: "owner",
    };
  }

  return {
    ok: false,
    status: 501,
    error: owner.acceptStripePayments
      ? "Stripe is not fully configured for this workspace. Connect Stripe under Settings -> Providers."
      : "Stripe is not enabled for this workspace.",
  };
}
