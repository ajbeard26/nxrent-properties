import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ambassadorPayoutStatusLabel,
  canTransitionAmbassadorPayout,
} from "@/lib/ambassador/payout-transitions";

describe("ambassador payout transitions", () => {
  it("allows ACH path to paid only after initiated", () => {
    assert.equal(canTransitionAmbassadorPayout("AWAITING_APPROVAL", "APPROVED"), true);
    assert.equal(canTransitionAmbassadorPayout("APPROVED", "PROCESSING"), true);
    assert.equal(canTransitionAmbassadorPayout("PROCESSING", "ACH_INITIATED"), true);
    assert.equal(canTransitionAmbassadorPayout("ACH_INITIATED", "PAID"), true);
    assert.equal(canTransitionAmbassadorPayout("APPROVED", "PAID"), false);
  });

  it("allows check path issue → mail → paid", () => {
    assert.equal(canTransitionAmbassadorPayout("PROCESSING", "CHECK_ISSUED"), true);
    assert.equal(canTransitionAmbassadorPayout("CHECK_ISSUED", "CHECK_MAILED"), true);
    assert.equal(canTransitionAmbassadorPayout("CHECK_MAILED", "PAID"), true);
    assert.equal(canTransitionAmbassadorPayout("CHECK_ISSUED", "VOIDED"), true);
  });

  it("blocks transitions from terminal paid", () => {
    assert.equal(canTransitionAmbassadorPayout("PAID", "CANCELLED"), false);
    assert.equal(canTransitionAmbassadorPayout("CANCELLED", "APPROVED"), false);
  });

  it("labels statuses for UI", () => {
    assert.equal(ambassadorPayoutStatusLabel("ACH_INITIATED"), "ACH initiated");
    assert.equal(ambassadorPayoutStatusLabel("CHECK_MAILED"), "Check mailed");
  });
});
