import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  commissionAvailableAt,
  commissionFingerprint,
  meetsAmbassadorMinimumPayout,
  shouldPromoteHeldCommission,
} from "@/lib/ambassador/access";
import { DEFAULT_AMBASSADOR_CONFIG } from "@/lib/ambassador/config-defaults";

describe("ambassador ledger hold → available", () => {
  it("fingerprints are stable and collide for same invoice", () => {
    const a = commissionFingerprint(["earned", "p1", "r1", "inv_1"]);
    const b = commissionFingerprint(["earned", "p1", "r1", "inv_1"]);
    const c = commissionFingerprint(["earned", "p1", "r1", "inv_2"]);
    assert.equal(a, b);
    assert.notEqual(a, c);
    assert.equal(a.length, 48);
  });

  it("holds commissions for configured days before available", () => {
    const from = new Date("2026-01-01T00:00:00.000Z");
    const availableAt = commissionAvailableAt(from, DEFAULT_AMBASSADOR_CONFIG.commissionHoldDays);
    assert.equal(availableAt.toISOString(), "2026-01-31T00:00:00.000Z");
    assert.equal(shouldPromoteHeldCommission(availableAt, new Date("2026-01-30T23:59:59.000Z")), false);
    assert.equal(shouldPromoteHeldCommission(availableAt, new Date("2026-01-31T00:00:00.000Z")), true);
  });

  it("carry-forwards balances below minimum payout", () => {
    assert.equal(meetsAmbassadorMinimumPayout(2499, DEFAULT_AMBASSADOR_CONFIG.minimumPayoutCents), false);
    assert.equal(meetsAmbassadorMinimumPayout(2500, DEFAULT_AMBASSADOR_CONFIG.minimumPayoutCents), true);
    assert.equal(meetsAmbassadorMinimumPayout(10_000, DEFAULT_AMBASSADOR_CONFIG.minimumPayoutCents), true);
  });
});
