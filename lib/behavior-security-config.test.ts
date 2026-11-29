import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BEHAVIOR_SECURITY_DEFAULTS } from "@/lib/behavior-security-defaults";

describe("behavior security defaults", () => {
  it("documents explainable threshold defaults", () => {
    assert.deepEqual(BEHAVIOR_SECURITY_DEFAULTS.failedLoginAlertCounts, [3, 5, 10]);
    assert.equal(BEHAVIOR_SECURITY_DEFAULTS.failedThenSuccessWindowMinutes, 30);
    assert.equal(BEHAVIOR_SECURITY_DEFAULTS.firstDevicePrivilegedWindowMinutes, 120);
    assert.equal(BEHAVIOR_SECURITY_DEFAULTS.minSignInsForHourBaseline, 8);
  });
});
