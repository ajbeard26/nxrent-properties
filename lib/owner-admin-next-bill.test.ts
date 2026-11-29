import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { resolveOwnerAdminNextBill } from "@/lib/owner-subscription-next-charge";

describe("resolveOwnerAdminNextBill", () => {
  const createdAt = new Date("2026-09-03T16:00:00.000Z");
  const now = new Date("2026-10-14T16:00:00.000Z");

  it("uses Stripe period end for live Dynasty-style active plans", () => {
    const next = resolveOwnerAdminNextBill(
      {
        createdAt,
        ownerSubscriptionNextChargeAt: new Date("2026-10-10T04:00:00.000Z"),
        stripeSubscriptionId: "sub_live",
        stripeSubscriptionStatus: "active",
        stripeCurrentPeriodEnd: new Date("2026-11-10T05:00:00.000Z"),
      },
      now,
    );
    assert.equal(next.source, "stripe");
    assert.equal(next.isEstimated, false);
    assert.equal(next.at.toISOString().slice(0, 10), "2026-11-10");
  });

  it("falls back to stored anchor when Stripe is not live", () => {
    const next = resolveOwnerAdminNextBill(
      {
        createdAt,
        ownerSubscriptionNextChargeAt: new Date("2026-09-28T04:00:00.000Z"),
        stripeSubscriptionId: null,
        stripeSubscriptionStatus: "canceled",
        stripeCurrentPeriodEnd: null,
      },
      now,
    );
    assert.notEqual(next.source, "stripe");
  });
});
