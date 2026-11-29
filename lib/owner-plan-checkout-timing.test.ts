import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { applyOwnerPlanCheckoutSubscriptionTiming } from "@/lib/owner-plan-checkout-timing";

describe("applyOwnerPlanCheckoutSubscriptionTiming", () => {
  it("during trial only sets trial_end so checkout can collect a card at $0", () => {
    const trialEnd = new Date("2026-08-20T04:00:00.000Z"); // midnight ET (EDT)
    const out = applyOwnerPlanCheckoutSubscriptionTiming(
      {},
      {
        withinTrial: true,
        trialEnd,
      },
    );
    assert.equal(out.trial_end, Math.floor(trialEnd.getTime() / 1000));
  });

  it("after trial leaves subscription_data empty so Stripe charges a full month", () => {
    const out = applyOwnerPlanCheckoutSubscriptionTiming(
      {},
      {
        withinTrial: false,
        trialEnd: new Date("2026-08-03T04:00:00.000Z"),
      },
    );
    assert.equal(out.trial_end, undefined);
  });
});
