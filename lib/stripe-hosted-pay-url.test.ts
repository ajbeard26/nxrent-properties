import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  isStripeHostedPayUrl,
  ownerCheckoutOpenError,
  pickStripeHostedInvoiceUrl,
  stripeInvoiceNeedsFinalize,
} from "@/lib/stripe-hosted-pay-url";

describe("isStripeHostedPayUrl", () => {
  it("accepts Stripe checkout and invoice hosts", () => {
    assert.equal(isStripeHostedPayUrl("https://checkout.stripe.com/c/pay/cs_test_123"), true);
    assert.equal(isStripeHostedPayUrl("https://invoice.stripe.com/i/acct_123/inv_123"), true);
    assert.equal(isStripeHostedPayUrl("https://billing.stripe.com/p/session/123"), true);
  });

  it("rejects NXRENT URLs so Pay bill cannot bounce to the same page", () => {
    assert.equal(isStripeHostedPayUrl("https://nxrent.com/account-status?subscribed=1"), false);
    assert.equal(isStripeHostedPayUrl("/account-status"), false);
    assert.equal(isStripeHostedPayUrl(""), false);
  });
});

describe("pickStripeHostedInvoiceUrl", () => {
  it("returns hosted pay URLs for open invoices", () => {
    assert.equal(
      pickStripeHostedInvoiceUrl({
        status: "open",
        hosted_invoice_url: "https://invoice.stripe.com/i/acct_123/inv_123",
      }),
      "https://invoice.stripe.com/i/acct_123/inv_123",
    );
  });

  it("skips paid, draft, and missing URLs", () => {
    assert.equal(
      pickStripeHostedInvoiceUrl({
        status: "paid",
        hosted_invoice_url: "https://invoice.stripe.com/i/acct_123/inv_123",
      }),
      null,
    );
    assert.equal(pickStripeHostedInvoiceUrl({ status: "open", hosted_invoice_url: null }), null);
    assert.equal(pickStripeHostedInvoiceUrl("in_123"), null);
    assert.equal(
      pickStripeHostedInvoiceUrl({
        status: "open",
        amount_due: 0,
        hosted_invoice_url: "https://invoice.stripe.com/i/acct_123/inv_123",
      }),
      null,
    );
  });
});

describe("stripeInvoiceNeedsFinalize", () => {
  it("finalizes draft invoices that have an amount due", () => {
    assert.equal(stripeInvoiceNeedsFinalize({ status: "draft", amount_due: 7900 }), true);
    assert.equal(stripeInvoiceNeedsFinalize({ status: "open", amount_due: 7900 }), false);
    assert.equal(stripeInvoiceNeedsFinalize({ status: "draft", amount_due: 0 }), false);
  });
});

describe("ownerCheckoutOpenError", () => {
  it("prefers the API error and otherwise names the failure", () => {
    assert.equal(
      ownerCheckoutOpenError(false, 502, { error: "Customer already has a subscription." }),
      "Customer already has a subscription.",
    );
    assert.equal(
      ownerCheckoutOpenError(true, 200, { url: "https://checkout.stripe.com/c/pay/cs_123" }),
      null,
    );
    assert.match(ownerCheckoutOpenError(false, 502, {}) || "", /did not answer in time/);
    assert.match(ownerCheckoutOpenError(false, 500, {}) || "", /HTTP 500/);
  });
});
