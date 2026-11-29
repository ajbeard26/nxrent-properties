import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DEFAULT_AMBASSADOR_CONFIG,
  nextAmbassadorPayoutDate,
  normalizeAmbassadorConfig,
} from "@/lib/ambassador/config-defaults";

describe("ambassador program config defaults", () => {
  it("ships required payout defaults", () => {
    assert.equal(DEFAULT_AMBASSADOR_CONFIG.minimumPayoutCents, 2500);
    assert.equal(DEFAULT_AMBASSADOR_CONFIG.commissionHoldDays, 30);
    assert.equal(DEFAULT_AMBASSADOR_CONFIG.payoutProcessingDay, 15);
    assert.equal(DEFAULT_AMBASSADOR_CONFIG.commissionRateBps, 1000);
    assert.equal(DEFAULT_AMBASSADOR_CONFIG.commissionDurationMonths, 12);
    assert.equal(DEFAULT_AMBASSADOR_CONFIG.achFeeCents, 0);
    assert.equal(DEFAULT_AMBASSADOR_CONFIG.checkFeeCents, 0);
  });

  it("normalizes and clamps overrides", () => {
    const cfg = normalizeAmbassadorConfig({
      payoutProcessingDay: 40,
      commissionRateBps: -1,
      requireTaxDocsBeforePayout: false,
    });
    assert.equal(cfg.payoutProcessingDay, 28);
    assert.equal(cfg.commissionRateBps, 0);
    assert.equal(cfg.requireTaxDocsBeforePayout, false);
  });

  it("schedules next payout on or after processing day", () => {
    const from = new Date(Date.UTC(2026, 0, 20));
    const next = nextAmbassadorPayoutDate(from, 15);
    assert.equal(next.getUTCMonth(), 1);
    assert.equal(next.getUTCDate(), 15);
  });
});
