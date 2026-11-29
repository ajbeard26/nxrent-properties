import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  parseOwnerCheckoutJson,
  subscriptionBlocksNewCheckout,
  subscriptionShouldCancelBeforeCheckout,
} from "@/lib/owner-plan-checkout-helpers";

describe("subscriptionShouldCancelBeforeCheckout", () => {
  it("cancels incomplete leftover Checkout subs", () => {
    assert.equal(subscriptionShouldCancelBeforeCheckout("incomplete", false), true);
    assert.equal(subscriptionShouldCancelBeforeCheckout("incomplete", true), true);
  });

  it("cancels card-less trials so Pay can start a real Checkout", () => {
    assert.equal(subscriptionShouldCancelBeforeCheckout("trialing", false), true);
    assert.equal(subscriptionShouldCancelBeforeCheckout("trialing", true), false);
  });

  it("leaves past_due and active plans alone", () => {
    assert.equal(subscriptionShouldCancelBeforeCheckout("past_due", true), false);
    assert.equal(subscriptionShouldCancelBeforeCheckout("active", true), false);
  });
});

describe("subscriptionBlocksNewCheckout", () => {
  it("blocks a second subscription when Stripe already has the plan", () => {
    assert.equal(subscriptionBlocksNewCheckout("past_due"), true);
    assert.equal(subscriptionBlocksNewCheckout("active"), true);
    assert.equal(subscriptionBlocksNewCheckout("canceled"), false);
    assert.equal(subscriptionBlocksNewCheckout("incomplete"), false);
  });
});

describe("parseOwnerCheckoutJson", () => {
  it("reads JSON bodies and ignores nginx HTML 502 pages", () => {
    assert.deepEqual(parseOwnerCheckoutJson('{"url":"https://checkout.stripe.com/c/pay/cs_1"}'), {
      url: "https://checkout.stripe.com/c/pay/cs_1",
    });
    assert.deepEqual(parseOwnerCheckoutJson("<html>502 Bad Gateway</html>"), {});
  });
});
