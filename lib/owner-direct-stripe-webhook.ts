import Stripe from "stripe";
import { appHref } from "@/lib/site-urls";

const OWNER_DIRECT_STRIPE_WEBHOOK_EVENTS = [
  "payment_intent.succeeded",
  "payment_intent.processing",
  "payment_intent.payment_failed",
  "payment_intent.canceled",
] as const;

export function ownerDirectStripeWebhookUrl(ownerId: string): string {
  return appHref(`/api/stripe/webhook/owner/${ownerId}`);
}

type EnsureOwnerDirectStripeWebhookResult =
  | { ok: true; secret: string; created: boolean }
  | { ok: false; error: string };

/**
 * Creates (or recreates) the owner-direct Stripe webhook endpoint and returns its signing secret.
 * Stripe only exposes the secret when an endpoint is created, so an existing endpoint without a
 * stored secret is deleted and replaced.
 */
export async function ensureOwnerDirectStripeWebhook(
  ownerId: string,
  stripeSecretKey: string,
  options?: { replaceExisting?: boolean },
): Promise<EnsureOwnerDirectStripeWebhookResult> {
  const webhookUrl = ownerDirectStripeWebhookUrl(ownerId);
  const stripe = new Stripe(stripeSecretKey.trim());

  try {
    const listed = await stripe.webhookEndpoints.list({ limit: 100 });
    const matches = listed.data.filter((ep) => ep.url === webhookUrl);

    if (matches.length > 0 && !options?.replaceExisting) {
      return { ok: false, error: "Webhook endpoint already exists in Stripe. Replace it to refresh the signing secret." };
    }

    for (const endpoint of matches) {
      await stripe.webhookEndpoints.del(endpoint.id);
    }

    const created = await stripe.webhookEndpoints.create({
      url: webhookUrl,
      enabled_events: [...OWNER_DIRECT_STRIPE_WEBHOOK_EVENTS],
      description: "NXRENT renter invoice payments",
    });

    if (!created.secret) {
      return { ok: false, error: "Stripe did not return a webhook signing secret." };
    }

    return { ok: true, secret: created.secret, created: true };
  } catch (e) {
    const message = e instanceof Error ? e.message : "Could not configure Stripe webhook.";
    return { ok: false, error: message.slice(0, 200) };
  }
}

/** Best-effort delete of the owner-direct Stripe webhook endpoint. Never throws. */
export async function deleteOwnerDirectStripeWebhook(
  ownerId: string,
  stripeSecretKey: string | null | undefined,
): Promise<void> {
  const secret = stripeSecretKey?.trim();
  if (!secret) return;
  try {
    const webhookUrl = ownerDirectStripeWebhookUrl(ownerId);
    const stripe = new Stripe(secret);
    const listed = await stripe.webhookEndpoints.list({ limit: 100 });
    for (const endpoint of listed.data.filter((ep) => ep.url === webhookUrl)) {
      await stripe.webhookEndpoints.del(endpoint.id);
    }
  } catch {
    /* best-effort */
  }
}
