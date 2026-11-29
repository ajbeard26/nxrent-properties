import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { classifyPlatformInvoice } from "@/lib/platform-invoice-kind";

describe("classifyPlatformInvoice", () => {
  it("marks a $0.78 subscription update as a proration", () => {
    assert.equal(
      classifyPlatformInvoice({
        status: "paid",
        billingReason: "subscription_update",
        amountPaidCents: 78,
        amountDueCents: 0,
        expectedCents: 3300,
        subscriptionStatus: "past_due",
      }),
      "proration",
    );
  });

  it("marks a full cycle payment as the plan renewal", () => {
    assert.equal(
      classifyPlatformInvoice({
        status: "paid",
        billingReason: "subscription_cycle",
        amountPaidCents: 3300,
        amountDueCents: 0,
        expectedCents: 3300,
        subscriptionStatus: "active",
      }),
      "full",
    );
  });

  it("keeps an open renewal separate from paid prorations", () => {
    assert.equal(
      classifyPlatformInvoice({
        status: "open",
        billingReason: "subscription_cycle",
        amountPaidCents: 0,
        amountDueCents: 3300,
        expectedCents: 3300,
        subscriptionStatus: "past_due",
      }),
      "open",
    );
  });
});
