import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  isValidPostalCode,
  isValidRegionCode,
  looksLikeCanadianPostal,
  looksLikeCanadianRegion,
  normalizePostalCode,
  validateLocationAddressForCountry,
} from "@/lib/address-regions";

describe("address-regions", () => {
  it("validates US ZIP and state", () => {
    assert.equal(isValidPostalCode("US", "10001"), true);
    assert.equal(isValidPostalCode("US", "10001-1234"), true);
    assert.equal(isValidPostalCode("US", "ABC"), false);
    assert.equal(isValidRegionCode("US", "NY"), true);
    assert.equal(isValidRegionCode("US", "ON"), false);
  });

  it("validates Canadian postal and province", () => {
    assert.equal(isValidPostalCode("CA", "M5V 2T6"), true);
    assert.equal(isValidPostalCode("CA", "m5v2t6"), true);
    assert.equal(isValidPostalCode("CA", "10001"), false);
    assert.equal(isValidRegionCode("CA", "ON"), true);
    assert.equal(isValidRegionCode("CA", "BC"), true);
    assert.equal(isValidRegionCode("CA", "NY"), false);
  });

  it("normalizes Canadian postal codes", () => {
    assert.equal(normalizePostalCode("CA", "m5v2t6"), "M5V 2T6");
  });

  it("flags Canadian-looking region/postal for backfill review", () => {
    assert.equal(looksLikeCanadianRegion("ON"), true);
    assert.equal(looksLikeCanadianPostal("K1A 0B1"), true);
    assert.equal(looksLikeCanadianPostal("10001"), false);
  });

  it("validateLocationAddressForCountry returns normalized fields", () => {
    const ok = validateLocationAddressForCountry("CA", { state: "on", zipCode: "m5v2t6" });
    assert.equal(ok.ok, true);
    if (ok.ok) {
      assert.equal(ok.state, "ON");
      assert.equal(ok.zipCode, "M5V 2T6");
    }
    const bad = validateLocationAddressForCountry("US", { state: "ON", zipCode: "10001" });
    assert.equal(bad.ok, false);
  });
});
