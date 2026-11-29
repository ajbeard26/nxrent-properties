import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  asOwnerPlanTier,
  nxrentPlanPaymentHeadline,
  nxrentPlanPaymentReasonLabel,
  nxrentPlanPaymentSourceLabel,
  shouldRecordNxrentPlanPayment,
} from "@/lib/nxrent-plan-payment";

describe("nxrent plan payment helpers", () => {
  it("skips free and invalid amounts", () => {
    assert.equal(shouldRecordNxrentPlanPayment(0), false);
    assert.equal(shouldRecordNxrentPlanPayment(-10), false);
    assert.equal(shouldRecordNxrentPlanPayment(Number.NaN), false);
    assert.equal(shouldRecordNxrentPlanPayment(2900), true);
  });

  it("maps plan and Stripe reason copy", () => {
    assert.equal(asOwnerPlanTier("solo"), "SOLO");
    assert.equal(asOwnerPlanTier("unknown"), "GROWTH");
    assert.equal(nxrentPlanPaymentReasonLabel("subscription_cycle"), "Monthly renewal");
    assert.equal(nxrentPlanPaymentSourceLabel("checkout_one_time"), "Catch-up checkout");
  });

  it("builds a staff-facing headline", () => {
    assert.equal(
      nxrentPlanPaymentHeadline({ salonName: "Harmony Hair", plan: "GROWTH", amountCents: 7900 }),
      "Harmony Hair paid $79.00 (Growth)",
    );
  });
});
