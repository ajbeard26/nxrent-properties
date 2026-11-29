import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ambassadorReferralUrl,
  generateAmbassadorReferralCode,
  normalizeReferralCode,
} from "@/lib/ambassador/codes";

describe("ambassador codes", () => {
  it("normalizes referral codes", () => {
    assert.equal(normalizeReferralCode(" nx-ab12 "), "NXAB12");
  });

  it("generates NX-prefixed codes", () => {
    const code = generateAmbassadorReferralCode("test@example.com");
    assert.match(code, /^NX[A-Z0-9]+$/);
    assert.ok(code.length >= 6);
  });

  it("builds referral URLs with amb param", () => {
    const url = ambassadorReferralUrl("NXTEST01", "https://nxrent.com");
    assert.equal(url, "https://nxrent.com/register?amb=NXTEST01");
  });
});
