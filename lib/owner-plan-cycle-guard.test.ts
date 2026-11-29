import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  isLikelyDuplicatePlanPayment,
  recentPlanPaymentCoversCycle,
} from "@/lib/owner-plan-cycle-guard";

describe("recentPlanPaymentCoversCycle", () => {
  it("treats a same-day $33 catch-up as already collected", () => {
    assert.equal(
      recentPlanPaymentCoversCycle(new Date("2026-10-30T14:40:00Z"), new Date("2026-10-30T17:32:00Z")),
      true,
    );
  });

  it("allows a new charge after a full month", () => {
    assert.equal(
      recentPlanPaymentCoversCycle(new Date("2026-09-27T16:56:00Z"), new Date("2026-10-30T14:40:00Z")),
      false,
    );
  });
});

describe("isLikelyDuplicatePlanPayment", () => {
  it("flags two $33 manual invoices a few hours apart", () => {
    assert.equal(
      isLikelyDuplicatePlanPayment({
        laterPaidAt: "2026-10-30T17:32:00Z",
        laterAmountCents: 3300,
        earlierPaidAt: "2026-10-30T14:40:00Z",
        earlierAmountCents: 3300,
        laterPaymentIntentId: "pi_2",
        earlierPaymentIntentId: "pi_1",
      }),
      true,
    );
  });

  it("does not flag a normal monthly renewal", () => {
    assert.equal(
      isLikelyDuplicatePlanPayment({
        laterPaidAt: "2026-10-30T14:40:00Z",
        laterAmountCents: 3300,
        earlierPaidAt: "2026-09-27T16:56:00Z",
        earlierAmountCents: 3300,
      }),
      false,
    );
  });
});
