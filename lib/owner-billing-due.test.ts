import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  repairPastOwnerBillingAnchor,
  resolveOwnerBillingDueForEscalation,
} from "@/lib/owner-billing-due";

const createdAt = new Date(2026, 7, 5, 9, 0, 0, 0);
const unpaidDueAt = new Date(2026, 7, 19, 12, 0, 0, 0);
const afterDueAt = new Date(2026, 7, 24, 12, 0, 0, 0);

describe("owner billing due dates", () => {
  it("preserves a stored unpaid date instead of advancing it to another month", () => {
    const repaired = repairPastOwnerBillingAnchor(
      { createdAt, ownerSubscriptionNextChargeAt: unpaidDueAt },
      afterDueAt,
    );

    assert.equal(repaired.getFullYear(), 2026);
    assert.equal(repaired.getMonth(), 7);
    assert.equal(repaired.getDate(), 19);
  });

  it("keeps day credits separate from the underlying unpaid due date", () => {
    const dueAt = resolveOwnerBillingDueForEscalation(
      {
        createdAt,
        ownerSubscriptionNextChargeAt: unpaidDueAt,
        referralCreditBalanceDays: 7,
      },
      afterDueAt,
    );

    assert.equal(dueAt.getFullYear(), 2026);
    assert.equal(dueAt.getMonth(), 7);
    assert.equal(dueAt.getDate(), 19);
  });
});
