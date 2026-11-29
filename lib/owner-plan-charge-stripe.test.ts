import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isMeaningfulOwnerPlanCollection } from "@/lib/owner-plan-charge-stripe";

describe("isMeaningfulOwnerPlanCollection", () => {
  it("rejects the Harmony $0.78 proration", () => {
    assert.equal(isMeaningfulOwnerPlanCollection(78), false);
    assert.equal(isMeaningfulOwnerPlanCollection(0), false);
    assert.equal(isMeaningfulOwnerPlanCollection(499), false);
  });

  it("accepts a founding Growth renewal and the $5 floor", () => {
    assert.equal(isMeaningfulOwnerPlanCollection(500), true);
    assert.equal(isMeaningfulOwnerPlanCollection(3300), true);
    assert.equal(isMeaningfulOwnerPlanCollection(6600), true);
  });
});
