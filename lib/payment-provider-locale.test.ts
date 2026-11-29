import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  assertBankDebitAllowedForSalon,
  providerCountryMatchesSalon,
} from "@/lib/payment-provider-locale";
import { paymentCurrencyCode, squarePaymentCurrency } from "@/lib/workspace-locale";

describe("payment-provider-locale", () => {
  it("matches Stripe/Square country codes to salon country", () => {
    assert.equal(providerCountryMatchesSalon("CA", "CA"), true);
    assert.equal(providerCountryMatchesSalon("CA", "US"), false);
    assert.equal(providerCountryMatchesSalon("US", "US"), true);
    assert.equal(providerCountryMatchesSalon("US", "CA"), false);
  });

  it("blocks ACH for Canadian salons", () => {
    assert.equal(assertBankDebitAllowedForSalon("US"), null);
    assert.match(assertBankDebitAllowedForSalon("CA") || "", /United States/);
  });

  it("selects payment currency codes from salon currency", () => {
    assert.equal(paymentCurrencyCode("CAD"), "cad");
    assert.equal(paymentCurrencyCode("USD"), "usd");
    assert.equal(squarePaymentCurrency("CAD"), "CAD");
    assert.equal(squarePaymentCurrency("USD"), "USD");
  });
});
