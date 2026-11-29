import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ownerDirectProcessorPatch,
  resolveOwnerDirectOnlineProcessor,
  resolveOwnerPaymentSettings,
} from "./payment-options";
import {
  SQUARE_DISCONNECT_CLEAR,
  STRIPE_DISCONNECT_CLEAR,
} from "./owner-provider-disconnect";
import {
  platformWebhookShouldSettleTenantPaymentIntent,
  portalInvoiceScopedToTenant,
} from "./platform-stripe-webhook-guards";
import { stripeIdempotencyKey } from "./stripe-idempotency";
import { squareTokenNeedsRefresh } from "./square-token-refresh-helpers";
import { resolveTenantCheckoutStripe } from "./tenant-checkout-stripe";

describe("payment rails wave 1 — Stripe portal idempotency", () => {
  it("builds stable portal card/ACH keys under Stripe’s length limit", () => {
    const paymentId = "pay_01HXYZ_tenant_invoice";
    const card = stripeIdempotencyKey("portalcard", paymentId);
    const ach = stripeIdempotencyKey("portalach", paymentId);
    assert.equal(card, stripeIdempotencyKey("portalcard", paymentId));
    assert.equal(ach, stripeIdempotencyKey("portalach", paymentId));
    assert.notEqual(card, ach);
    assert.ok(card.length <= 255);
    assert.ok(ach.length <= 255);
    assert.match(card, /^[A-Za-z0-9_-]+$/);
  });
});

describe("payment rails wave 1 — Stripe XOR Square exclusivity", () => {
  it("selecting Stripe clears Square accept flags", () => {
    const patch = ownerDirectProcessorPatch("stripe");
    assert.equal(patch.acceptStripePayments, true);
    assert.equal(patch.acceptSquarePayments, false);
    assert.equal(patch.acceptSquareAch, false);
    assert.equal(resolveOwnerDirectOnlineProcessor(patch), "stripe");
  });

  it("selecting Square clears Stripe accept flags", () => {
    const patch = ownerDirectProcessorPatch("square");
    assert.equal(patch.acceptSquarePayments, true);
    assert.equal(patch.acceptStripePayments, false);
    assert.equal(patch.acceptStripeAch, false);
    assert.equal(resolveOwnerDirectOnlineProcessor(patch), "square");
  });

  it("retired PLATFORM_COLLECT is treated as owner-direct", () => {
    const settings = resolveOwnerPaymentSettings({
      paymentMode: "PLATFORM_COLLECT",
      acceptCashPayments: true,
      acceptSquarePayments: true,
      acceptStripePayments: true,
      acceptStripeAch: true,
      acceptSquareAch: true,
      stripePublishableKey: "pk_test",
      stripeSecretKey: "sk_test",
    });
    assert.equal(settings.paymentMode, "OWNER_DIRECT");
    assert.equal(settings.acceptSquareAch, false);
    assert.equal(settings.acceptStripePayments, true);
    assert.equal(settings.acceptStripeAch, true);
  });
});

describe("payment rails wave 1 — Square refresh + disconnect", () => {
  it("flags tokens inside the refresh skew window", () => {
    const now = Date.parse("2026-10-12T12:00:00.000Z");
    const fresh = new Date(now + 48 * 60 * 60 * 1000);
    const soon = new Date(now + 12 * 60 * 60 * 1000);
    const expired = new Date(now - 60_000);
    assert.equal(squareTokenNeedsRefresh(null, now), false);
    assert.equal(squareTokenNeedsRefresh(fresh, now), false);
    assert.equal(squareTokenNeedsRefresh(soon, now), true);
    assert.equal(squareTokenNeedsRefresh(expired, now), true);
  });

  it("disconnect payloads wipe Square credentials and accept flags", () => {
    assert.equal(SQUARE_DISCONNECT_CLEAR.squareAccessToken, null);
    assert.equal(SQUARE_DISCONNECT_CLEAR.squareRefreshToken, null);
    assert.equal(SQUARE_DISCONNECT_CLEAR.squareTokenExpiresAt, null);
    assert.equal(SQUARE_DISCONNECT_CLEAR.squareViaOAuthConnect, false);
    assert.equal(SQUARE_DISCONNECT_CLEAR.acceptSquarePayments, false);
    assert.equal(SQUARE_DISCONNECT_CLEAR.acceptSquareAch, false);
  });

  it("disconnect payloads wipe Stripe credentials and accept flags", () => {
    assert.equal(STRIPE_DISCONNECT_CLEAR.stripeSecretKey, null);
    assert.equal(STRIPE_DISCONNECT_CLEAR.stripePublishableKey, null);
    assert.equal(STRIPE_DISCONNECT_CLEAR.stripeWebhookSecret, null);
    assert.equal(STRIPE_DISCONNECT_CLEAR.acceptStripePayments, false);
    assert.equal(STRIPE_DISCONNECT_CLEAR.acceptStripeAch, false);
  });
});

describe("payment rails wave 1 — owner-direct + tenant isolation", () => {
  it("treats leftover PLATFORM_COLLECT as owner-direct Stripe checkout when keys exist", async () => {
    const result = await resolveTenantCheckoutStripe({
      paymentMode: "PLATFORM_COLLECT",
      acceptStripePayments: true,
      stripePublishableKey: "pk_test_x",
      stripeSecretKey: "sk_test_x",
      stripeConnectAccountId: null,
      stripeConnectChargesEnabled: false,
      stripeConnectPayoutsEnabled: false,
    });
    assert.equal(result.ok, true);
    if (result.ok) {
      assert.equal(result.account, "owner");
      assert.equal(result.publishableKey, "pk_test_x");
    }
  });

  it("uses owner keys for OWNER_DIRECT Stripe checkout", async () => {
    const result = await resolveTenantCheckoutStripe({
      paymentMode: "OWNER_DIRECT",
      acceptStripePayments: true,
      stripePublishableKey: "pk_test_owner",
      stripeSecretKey: "sk_test_owner",
      stripeConnectAccountId: null,
      stripeConnectChargesEnabled: false,
      stripeConnectPayoutsEnabled: false,
    });
    assert.equal(result.ok, true);
    if (result.ok) {
      assert.equal(result.account, "owner");
      assert.equal(result.publishableKey, "pk_test_owner");
    }
  });

  it("scopes portal invoices to the session tenant only", () => {
    assert.equal(portalInvoiceScopedToTenant("ten_a", "ten_a"), true);
    assert.equal(portalInvoiceScopedToTenant("ten_a", "ten_b"), false);
    assert.equal(portalInvoiceScopedToTenant("", "ten_a"), false);
  });
});

describe("payment rails wave 1 — platform webhook ignores non-rent noise", () => {
  it("ignores SaaS subscription metadata on payment_intent handlers", () => {
    assert.equal(
      platformWebhookShouldSettleTenantPaymentIntent({
        kind: "nxrent_owner_subscription",
        invoiceId: "inv_1",
        tenantId: "ten_1",
      }),
      false,
    );
    assert.equal(
      platformWebhookShouldSettleTenantPaymentIntent({
        kind: "owner_subscription_renewal",
        invoiceId: "inv_1",
        tenantId: "ten_1",
      }),
      false,
    );
  });

  it("ignores intents without invoice + tenant metadata", () => {
    assert.equal(platformWebhookShouldSettleTenantPaymentIntent({}), false);
    assert.equal(
      platformWebhookShouldSettleTenantPaymentIntent({ invoiceId: "inv_1" }),
      false,
    );
    assert.equal(
      platformWebhookShouldSettleTenantPaymentIntent({ tenantId: "ten_1" }),
      false,
    );
  });

  it("allows clear tenant-invoice payment intents", () => {
    assert.equal(
      platformWebhookShouldSettleTenantPaymentIntent({
        kind: "tenant_invoice_card",
        invoiceId: "inv_1",
        tenantId: "ten_1",
      }),
      true,
    );
  });
});
