import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  bankDebitAllowedForCountry,
  defaultCurrencyForCountry,
  dollarsToMinorUnits,
  paymentCurrencyCode,
  resolveSignupLocale,
  salonHasFinancialActivity,
  squarePaymentCurrency,
} from "@/lib/workspace-locale";

describe("workspace-locale", () => {
  it("defaults currency and timezone from country", () => {
    assert.equal(defaultCurrencyForCountry("US"), "USD");
    assert.equal(defaultCurrencyForCountry("CA"), "CAD");
    const us = resolveSignupLocale({ country: "US" });
    assert.equal(us.ok, true);
    if (us.ok) {
      assert.equal(us.currency, "USD");
      assert.equal(us.timeZone, "America/New_York");
    }
    const ca = resolveSignupLocale({ country: "CA", timeZone: "America/Vancouver" });
    assert.equal(ca.ok, true);
    if (ca.ok) {
      assert.equal(ca.currency, "CAD");
      assert.equal(ca.timeZone, "America/Vancouver");
    }
  });

  it("rejects mismatched currency for country", () => {
    const bad = resolveSignupLocale({ country: "CA", currency: "USD" });
    assert.equal(bad.ok, false);
  });

  it("preselects Canada from signup query", () => {
    const ca = resolveSignupLocale({ country: "ca" });
    assert.equal(ca.ok, true);
    if (ca.ok) assert.equal(ca.country, "CA");
  });

  it("maps payment currency codes and blocks ACH for CA", () => {
    assert.equal(paymentCurrencyCode("CAD"), "cad");
    assert.equal(squarePaymentCurrency("CAD"), "CAD");
    assert.equal(bankDebitAllowedForCountry("CA"), false);
    assert.equal(bankDebitAllowedForCountry("US"), true);
  });

  it("detects financial activity for country lock", () => {
    assert.equal(
      salonHasFinancialActivity({
        invoiceCount: 0,
        paymentCount: 0,
        depositLedgerCount: 0,
        nxrentPlanPaymentCount: 0,
      }),
      false,
    );
    assert.equal(
      salonHasFinancialActivity({
        invoiceCount: 1,
        paymentCount: 0,
        depositLedgerCount: 0,
        nxrentPlanPaymentCount: 0,
      }),
      true,
    );
  });

  it("converts dollars to minor units without float drift", () => {
    assert.equal(dollarsToMinorUnits(16.5), 1650);
    assert.equal(dollarsToMinorUnits(49.99), 4999);
  });
});
