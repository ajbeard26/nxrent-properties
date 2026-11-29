import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PLAN_SMS_INCLUDED, planAllowsSmsEvent } from "@/lib/plans";

describe("plan SMS caps and messaging events", () => {
  it("keeps Starter / Growth / Scale included SMS unchanged", () => {
    assert.equal(PLAN_SMS_INCLUDED.SOLO, 100);
    assert.equal(PLAN_SMS_INCLUDED.GROWTH, 300);
    assert.equal(PLAN_SMS_INCLUDED.SCALE, 500);
  });

  it("allows work-order SMS updates on Growth+", () => {
    assert.equal(planAllowsSmsEvent("SOLO", "tenant.maintenance.sms_update"), false);
    assert.equal(planAllowsSmsEvent("GROWTH", "tenant.maintenance.sms_update"), true);
    assert.equal(planAllowsSmsEvent("SCALE", "tenant.maintenance.sms_update"), true);
  });

  it("still blocks non-allowlisted maintenance.status_changed for SMS gating", () => {
    assert.equal(planAllowsSmsEvent("GROWTH", "maintenance.status_changed"), false);
  });

  it("allows renter message SMS on Growth+", () => {
    assert.equal(planAllowsSmsEvent("SOLO", "tenant.message.new"), false);
    assert.equal(planAllowsSmsEvent("GROWTH", "tenant.message.new"), true);
  });
});
