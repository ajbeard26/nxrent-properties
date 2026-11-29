import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  isQualifyingOwnerPlanCyclePayment,
  ownerPlanAdvanceMonths,
} from "@/lib/owner-plan-invoice-qualify";

describe("isQualifyingOwnerPlanCyclePayment", () => {
  it("rejects tiny proration invoices that must not clear pay hold", () => {
    const ok = isQualifyingOwnerPlanCyclePayment({
      amountPaidCents: 78,
      expectedCents: 3300,
      billingReason: "subscription_update",
      stripeSubscriptionStatus: "past_due",
      periodEnd: new Date("2026-10-01T04:00:00.000Z"),
      previousNextChargeAt: new Date("2026-09-26T04:00:00.000Z"),
      now: new Date("2026-09-26T12:00:00.000Z"),
    });
    assert.equal(ok, false);
  });

  it("accepts founding Growth renewal amount on subscription_cycle", () => {
    const ok = isQualifyingOwnerPlanCyclePayment({
      amountPaidCents: 3300,
      expectedCents: 3300,
      billingReason: "subscription_cycle",
      stripeSubscriptionStatus: "active",
      periodEnd: new Date("2026-10-26T04:00:00.000Z"),
      previousNextChargeAt: new Date("2026-09-26T04:00:00.000Z"),
      now: new Date("2026-09-26T12:00:00.000Z"),
    });
    assert.equal(ok, true);
  });

  it("accepts cycle invoice within $1 of expected", () => {
    const ok = isQualifyingOwnerPlanCyclePayment({
      amountPaidCents: 3299,
      expectedCents: 3300,
      billingReason: "subscription_cycle",
      stripeSubscriptionStatus: "active",
    });
    assert.equal(ok, true);
  });

  it("accepts half-or-more cycle payment when billing_reason is cycle", () => {
    const ok = isQualifyingOwnerPlanCyclePayment({
      amountPaidCents: 1700,
      expectedCents: 3300,
      billingReason: "subscription_cycle",
      stripeSubscriptionStatus: "past_due",
    });
    assert.equal(ok, true);
  });
});

describe("ownerPlanAdvanceMonths", () => {
  it("returns 12 for yearly and 1 for monthly", () => {
    assert.equal(ownerPlanAdvanceMonths("year"), 12);
    assert.equal(ownerPlanAdvanceMonths("month"), 1);
    assert.equal(ownerPlanAdvanceMonths(null), 1);
  });
});
