import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  computeOwnerRenewalAmountCentsForInterval,
  computeOwnerRenewalAmountUsd,
} from "@/lib/owner-subscription-renewal-amount";

const growthOwner = {
  selectedPlan: "GROWTH",
  createdAt: new Date(2026, 7, 1, 12, 0, 0, 0),
  foundingDiscountApplied: false,
  foundingDiscountPercent: 0,
  referralDiscountAmount: 0,
  referralCreditBalanceMonths: 0,
  ownerSubscriptionNextChargeAt: null,
};

const luxFoundingGrowth = {
  ...growthOwner,
  foundingDiscountApplied: true,
  foundingDiscountPercent: 50,
};

describe("computeOwnerRenewalAmountUsd", () => {
  it("is $0 during the 7-day trial", () => {
    assert.equal(computeOwnerRenewalAmountUsd(growthOwner, new Date(2026, 7, 5, 12, 0, 0, 0)), 0);
  });

  it("charges the full monthly price after trial, with no proration stub", () => {
    assert.equal(computeOwnerRenewalAmountUsd(growthOwner, new Date(2026, 7, 20, 12, 0, 0, 0)), 66);
  });

  it("does not treat banked free months as applied renewal coverage", () => {
    assert.equal(
      computeOwnerRenewalAmountUsd(
        { ...growthOwner, referralCreditBalanceMonths: 2 },
        new Date(2026, 7, 20, 12, 0, 0, 0),
      ),
      66,
    );
  });

  it("matches Lux-style founding Growth annual ($316.80)", () => {
    const now = new Date(2026, 9, 16, 12, 0, 0, 0);
    assert.equal(computeOwnerRenewalAmountUsd(luxFoundingGrowth, now), 33);
    assert.equal(computeOwnerRenewalAmountCentsForInterval(luxFoundingGrowth, "year", now), 31680);
    assert.equal(computeOwnerRenewalAmountCentsForInterval(luxFoundingGrowth, "month", now), 3300);
  });
});
