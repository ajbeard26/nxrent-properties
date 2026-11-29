import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  collapseRepeatedEmails,
  findDuplicatePaymentCandidates,
  hasOpenHoldNoticeEpisode,
  pickExistingPlanPayment,
  planPaidDedupeKey,
} from "@/lib/notification-idempotency";

describe("hold notice episodes", () => {
  it("allows the first hold notice", () => {
    assert.equal(hasOpenHoldNoticeEpisode({ lastHoldAt: null, lastRestoreAt: null }), false);
  });

  it("blocks another hold notice until the workspace is restored", () => {
    assert.equal(
      hasOpenHoldNoticeEpisode({
        lastHoldAt: new Date("2026-10-31T15:33:00Z"),
        lastRestoreAt: null,
      }),
      true,
    );
  });

  it("allows a new hold after a later restore", () => {
    assert.equal(
      hasOpenHoldNoticeEpisode({
        lastHoldAt: new Date("2026-10-30T12:00:00Z"),
        lastRestoreAt: new Date("2026-10-31T14:00:00Z"),
      }),
      false,
    );
  });
});

describe("plan payment identity", () => {
  it("reuses a row that already has the same payment intent", () => {
    const existing = pickExistingPlanPayment(
      { stripePaymentIntentId: "pi_123" },
      [
        {
          id: "pay_1",
          stripeInvoiceId: "in_old",
          stripeCheckoutSessionId: null,
          stripePaymentIntentId: "pi_123",
        },
      ],
    );
    assert.equal(existing?.id, "pay_1");
  });

  it("prefers invoice id over payment intent", () => {
    const existing = pickExistingPlanPayment(
      { stripeInvoiceId: "in_new", stripePaymentIntentId: "pi_123" },
      [
        { id: "pay_inv", stripeInvoiceId: "in_new", stripeCheckoutSessionId: null, stripePaymentIntentId: null },
        { id: "pay_pi", stripeInvoiceId: null, stripeCheckoutSessionId: null, stripePaymentIntentId: "pi_123" },
      ],
    );
    assert.equal(existing?.id, "pay_inv");
  });

  it("builds a stable staff-email key from the Stripe invoice", () => {
    assert.equal(planPaidDedupeKey({ stripeInvoiceId: "in_99", paymentId: "pay_1" }), "plan_paid:inv:in_99");
  });
});

describe("email collapse", () => {
  it("groups consecutive identical hold messages", () => {
    const groups = collapseRepeatedEmails([
      { to: "a@x.com", subject: "hold", type: "owner_payment_hold" },
      { to: "a@x.com", subject: "hold", type: "owner_payment_hold" },
      { to: "staff@x.com", subject: "paid $33", type: "admin_nxrent_plan_paid" },
    ]);
    assert.equal(groups.length, 2);
    assert.equal(groups[0]?.count, 2);
    assert.equal(groups[1]?.count, 1);
  });
});

describe("duplicate payment review", () => {
  it("flags same-owner same-amount charges within two hours when processor ids differ", () => {
    const found = findDuplicatePaymentCandidates([
      {
        id: "a",
        ownerId: "own_1",
        amountCents: 3300,
        paidAt: "2026-10-31T15:32:00Z",
        source: "subscription_invoice",
        stripeInvoiceId: "in_1",
        stripePaymentIntentId: "pi_1",
      },
      {
        id: "b",
        ownerId: "own_1",
        amountCents: 3300,
        paidAt: "2026-10-31T15:40:00Z",
        source: "checkout_one_time",
        stripeCheckoutSessionId: "cs_1",
        stripePaymentIntentId: "pi_2",
      },
    ]);
    assert.equal(found.length, 1);
    assert.equal(found[0]?.minutesApart, 8);
  });

  it("does not flag two rows that share a payment intent", () => {
    const found = findDuplicatePaymentCandidates([
      {
        id: "a",
        ownerId: "own_1",
        amountCents: 3300,
        paidAt: "2026-10-31T15:32:00Z",
        source: "subscription_invoice",
        stripeInvoiceId: "in_1",
        stripePaymentIntentId: "pi_same",
      },
      {
        id: "b",
        ownerId: "own_1",
        amountCents: 3300,
        paidAt: "2026-10-31T15:33:00Z",
        source: "checkout_one_time",
        stripeCheckoutSessionId: "cs_1",
        stripePaymentIntentId: "pi_same",
      },
    ]);
    assert.equal(found.length, 0);
  });
});
