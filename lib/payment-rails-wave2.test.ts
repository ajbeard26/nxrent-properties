import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { normalizeBillingInterval } from "./billing-interval";
import {
  getTenantCheckoutMethods,
  hasLegacySquareAchBankOnFile,
  isRetiredSquareAchAutopayMethod,
  resolveAchCheckoutProvider,
  resolveOwnerPaymentSettings,
} from "./payment-options";
import {
  decryptPaymentSecret,
  encryptPaymentSecret,
  looksEncryptedPaymentSecret,
  tryEncryptPaymentSecretForMigrate,
} from "./payment-secret-crypto-core";
import { sealOwnerPaymentSecretsForWrite, unsealOwnerPaymentSecrets } from "./owner-payment-secrets";
import { randomBytes } from "node:crypto";

function getPriceIdForPlan(
  priceIds: { SOLO: string; GROWTH: string; SCALE: string },
  plan: string | null | undefined,
): string | null {
  const key = (plan ?? "").toUpperCase() as keyof typeof priceIds;
  return priceIds[key] ?? null;
}

describe("payment rails wave 2 — Square ACH retirement", () => {
  it("keeps Square ACH off tenant checkout and treats PLATFORM_COLLECT as owner-direct", () => {
    const settings = resolveOwnerPaymentSettings({
      paymentMode: "PLATFORM_COLLECT",
      acceptCashPayments: false,
      acceptSquarePayments: true,
      acceptStripePayments: false,
      acceptSquareAch: true,
      squareApplicationId: "sq0idp-app",
      squareAccessToken: "sq0atp-token",
      squareLocationId: "L123ABC",
    });
    assert.equal(settings.paymentMode, "OWNER_DIRECT");
    assert.equal(settings.acceptSquareAch, false);
    assert.equal(resolveAchCheckoutProvider(settings), null);
    assert.equal(getTenantCheckoutMethods(settings).includes("ACH"), false);
    assert.deepEqual(getTenantCheckoutMethods(settings), ["SQUARE"]);
  });

  it("detects legacy Square ACH bank-on-file", () => {
    assert.equal(
      hasLegacySquareAchBankOnFile({
        paymentProvider: "SQUARE",
        paymentMethod: "ACH",
        squareBankAuthToken: "auth_tok",
        squareBankAccountId: "bank_1",
      }),
      true,
    );
    assert.equal(
      hasLegacySquareAchBankOnFile({
        paymentProvider: "SQUARE",
        paymentMethod: "CARD",
        squareBankAuthToken: "auth_tok",
        squareBankAccountId: "bank_1",
      }),
      false,
    );
  });

  it("marks ACH-only Square tenants as retired for autopay", () => {
    assert.equal(
      isRetiredSquareAchAutopayMethod({
        paymentProvider: "SQUARE",
        paymentMethod: "ACH",
        squareBankAuthToken: "auth_tok",
        squareBankAccountId: "bank_1",
        squareCardId: null,
      }),
      true,
    );
    assert.equal(
      isRetiredSquareAchAutopayMethod({
        paymentProvider: "SQUARE",
        paymentMethod: "ACH",
        squareBankAuthToken: "auth_tok",
        squareBankAccountId: "bank_1",
        squareCardId: "ccof_card",
      }),
      false,
    );
  });
});

describe("payment rails wave 2 — plan change interval", () => {
  it("normalizes yearly billing interval aliases", () => {
    assert.equal(normalizeBillingInterval("year"), "year");
    assert.equal(normalizeBillingInterval("yearly"), "year");
    assert.equal(normalizeBillingInterval("annual"), "year");
    assert.equal(normalizeBillingInterval("month"), "month");
    assert.equal(normalizeBillingInterval(""), "month");
  });

  it("resolves Stripe price IDs by plan code", () => {
    const monthly = { SOLO: "price_m_solo", GROWTH: "price_m_growth", SCALE: "price_m_scale" };
    const yearly = { SOLO: "price_y_solo", GROWTH: "price_y_growth", SCALE: "price_y_scale" };
    assert.equal(getPriceIdForPlan(monthly, "GROWTH"), "price_m_growth");
    assert.equal(getPriceIdForPlan(yearly, "GROWTH"), "price_y_growth");
    assert.equal(getPriceIdForPlan(yearly, "unknown"), null);
  });
});

describe("payment rails wave 2 — payment secret encryption", () => {
  const prevKey = process.env.NXRENT_PAYMENT_SECRETS_KEY;
  const prevPrev = process.env.NXRENT_PAYMENT_SECRETS_KEY_PREVIOUS;

  function withKey(key: string | undefined, fn: () => void) {
    if (key === undefined) delete process.env.NXRENT_PAYMENT_SECRETS_KEY;
    else process.env.NXRENT_PAYMENT_SECRETS_KEY = key;
    try {
      fn();
    } finally {
      if (prevKey === undefined) delete process.env.NXRENT_PAYMENT_SECRETS_KEY;
      else process.env.NXRENT_PAYMENT_SECRETS_KEY = prevKey;
      if (prevPrev === undefined) delete process.env.NXRENT_PAYMENT_SECRETS_KEY_PREVIOUS;
      else process.env.NXRENT_PAYMENT_SECRETS_KEY_PREVIOUS = prevPrev;
    }
  }

  it("round-trips AES-GCM ciphertext with the configured key", () => {
    const key = randomBytes(32).toString("hex");
    withKey(key, () => {
      const sealed = encryptPaymentSecret("sk_test_secret_value");
      assert.ok(sealed);
      assert.equal(looksEncryptedPaymentSecret(sealed), true);
      assert.equal(decryptPaymentSecret(sealed), "sk_test_secret_value");
    });
  });

  it("dual-reads plaintext when unencrypted", () => {
    withKey(undefined, () => {
      assert.equal(decryptPaymentSecret("sk_live_plain"), "sk_live_plain");
      assert.equal(looksEncryptedPaymentSecret("sk_live_plain"), false);
    });
  });

  it("skips already-encrypted values in migrate helper", () => {
    const key = randomBytes(32).toString("base64");
    withKey(key, () => {
      const once = encryptPaymentSecret("tok_abc")!;
      const again = tryEncryptPaymentSecretForMigrate(once);
      assert.equal(again.ok, true);
      if (again.ok) {
        assert.equal(again.skipped, true);
        assert.equal(again.value, once);
      }
    });
  });

  it("seal/unseal owner secret bags", () => {
    const key = randomBytes(32).toString("hex");
    withKey(key, () => {
      const sealed = sealOwnerPaymentSecretsForWrite({
        stripeSecretKey: "sk_test_1",
        squareAccessToken: "sq0atp-1",
      });
      assert.equal(looksEncryptedPaymentSecret(sealed.stripeSecretKey), true);
      const open = unsealOwnerPaymentSecrets(sealed);
      assert.equal(open.stripeSecretKey, "sk_test_1");
      assert.equal(open.squareAccessToken, "sq0atp-1");
    });
  });

  it("decrypts with PREVIOUS key after rotation", () => {
    const oldKey = randomBytes(32).toString("hex");
    const newKey = randomBytes(32).toString("hex");
    let ciphertext = "";
    withKey(oldKey, () => {
      ciphertext = encryptPaymentSecret("sq0csp-refresh")!;
    });
    process.env.NXRENT_PAYMENT_SECRETS_KEY = newKey;
    process.env.NXRENT_PAYMENT_SECRETS_KEY_PREVIOUS = oldKey;
    try {
      assert.equal(decryptPaymentSecret(ciphertext), "sq0csp-refresh");
    } finally {
      if (prevKey === undefined) delete process.env.NXRENT_PAYMENT_SECRETS_KEY;
      else process.env.NXRENT_PAYMENT_SECRETS_KEY = prevKey;
      if (prevPrev === undefined) delete process.env.NXRENT_PAYMENT_SECRETS_KEY_PREVIOUS;
      else process.env.NXRENT_PAYMENT_SECRETS_KEY_PREVIOUS = prevPrev;
    }
  });
});
