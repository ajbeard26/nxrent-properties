import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { randomBytes } from "node:crypto";
import {
  maskOpsEmail,
  ownerSubscriptionAnchorNeedsRepair,
  parseProviderEventStatus,
  parseProviderFilter,
  squareNeedsReconnectWhere,
  stripeWebhookMissingWhere,
  legacySquareAchTenantWhere,
} from "./payment-rails-exceptions";
import {
  platformWebhookShouldSettleTenantPaymentIntent,
  portalInvoiceScopedToTenant,
} from "./platform-stripe-webhook-guards";
import {
  decryptPaymentSecret,
  encryptPaymentSecret,
  looksEncryptedPaymentSecret,
  PAYMENT_SECRET_PREFIX,
} from "./payment-secret-crypto-core";
import { sealOwnerPaymentSecretsForWrite, unsealOwnerPaymentSecrets } from "./owner-payment-secrets";
import {
  getTenantCheckoutMethods,
  hasLegacySquareAchBankOnFile,
  isRetiredSquareAchAutopayMethod,
  ownerDirectProcessorPatch,
  resolveAchCheckoutProvider,
  resolveOwnerPaymentSettings,
} from "./payment-options";
import { squareTokenNeedsRefresh } from "./square-token-refresh-helpers";
import { normalizeBillingInterval } from "./billing-interval";
import {
  isPlatformPaymentSecretConfigKey,
  sealPlatformConfigSecret,
  unsealPlatformConfigSecret,
} from "./platform-payment-secrets";

describe("payment rails wave 3 — exception predicates", () => {
  it("masks emails for ops lists", () => {
    assert.equal(maskOpsEmail("owner@salon.com"), "o***@salon.com");
    assert.equal(maskOpsEmail(""), "—");
    assert.equal(maskOpsEmail("not-an-email"), "—");
  });

  it("parses provider event filters", () => {
    assert.equal(parseProviderEventStatus("failed"), "failed");
    assert.equal(parseProviderEventStatus("PROCESSING"), "processing");
    assert.equal(parseProviderEventStatus(null), "failed");
    assert.equal(parseProviderFilter("stripe"), "stripe");
    assert.equal(parseProviderFilter("SQUARE"), "square");
    assert.equal(parseProviderFilter("all"), null);
  });

  it("builds Square reconnect and Stripe webhook where clauses", () => {
    const now = new Date("2026-10-12T12:00:00.000Z");
    const sq = squareNeedsReconnectWhere(now);
    assert.equal(sq.acceptSquarePayments, true);
    assert.equal(sq.squareViaOAuthConnect, true);
    const wh = stripeWebhookMissingWhere();
    assert.equal(wh.acceptStripePayments, true);
    const ach = legacySquareAchTenantWhere();
    assert.equal(ach.paymentProvider, "SQUARE");
    assert.equal(ach.paymentMethod, "ACH");
  });

  it("flags SaaS anchor drift when aligned day differs", () => {
    const a = new Date("2026-01-15T05:00:00.000Z");
    const b = new Date("2026-01-16T05:00:00.000Z");
    assert.equal(
      ownerSubscriptionAnchorNeedsRepair({
        createdAt: a,
        nextChargeAt: a,
        alignedNextChargeAt: b,
      }),
      true,
    );
    assert.equal(
      ownerSubscriptionAnchorNeedsRepair({
        createdAt: a,
        nextChargeAt: a,
        alignedNextChargeAt: a,
      }),
      false,
    );
  });
});

describe("payment rails wave 3 — webhook / ACH / interval matrix", () => {
  it("ignores SaaS and incomplete tenant PI metadata", () => {
    assert.equal(
      platformWebhookShouldSettleTenantPaymentIntent({
        kind: "nxrent_owner_subscription",
        invoiceId: "inv",
        tenantId: "ten",
      }),
      false,
    );
    assert.equal(
      platformWebhookShouldSettleTenantPaymentIntent({
        kind: "tenant_invoice_card",
        invoiceId: "inv_1",
        tenantId: "ten_1",
      }),
      true,
    );
    assert.equal(portalInvoiceScopedToTenant("a", "b"), false);
  });

  it("keeps Square ACH retired and Stripe XOR Square exclusive", () => {
    const retired = resolveOwnerPaymentSettings({
      paymentMode: "PLATFORM_COLLECT",
      acceptCashPayments: false,
      acceptSquarePayments: true,
      acceptStripePayments: false,
      acceptSquareAch: true,
      squareApplicationId: "sq0idp-app",
      squareAccessToken: "sq0atp-token",
      squareLocationId: "L123ABC",
    });
    assert.equal(retired.paymentMode, "OWNER_DIRECT");
    assert.equal(retired.acceptSquareAch, false);
    assert.equal(resolveAchCheckoutProvider(retired), null);
    assert.equal(getTenantCheckoutMethods(retired).includes("ACH"), false);
    assert.equal(
      isRetiredSquareAchAutopayMethod({
        paymentProvider: "SQUARE",
        paymentMethod: "ACH",
        squareBankAuthToken: "t",
        squareBankAccountId: "b",
        squareCardId: null,
      }),
      true,
    );
    assert.equal(hasLegacySquareAchBankOnFile({
      paymentProvider: "SQUARE",
      paymentMethod: "ACH",
      squareBankAuthToken: "t",
      squareBankAccountId: "b",
    }), true);
    const stripe = ownerDirectProcessorPatch("stripe");
    assert.equal(stripe.acceptSquarePayments, false);
    assert.equal(stripe.acceptStripePayments, true);
    assert.equal(stripe.acceptSquareAch, false);
  });

  it("refreshes Square tokens inside skew and normalizes yearly interval", () => {
    const now = Date.parse("2026-10-12T00:00:00.000Z");
    assert.equal(squareTokenNeedsRefresh(new Date(now + 60_000), now), true);
    assert.equal(squareTokenNeedsRefresh(new Date(now + 48 * 3600_000), now), false);
    assert.equal(normalizeBillingInterval("yearly"), "year");
  });
});

describe("payment rails wave 3 — encrypt edge cases", () => {
  const prevKey = process.env.NXRENT_PAYMENT_SECRETS_KEY;
  const prevPrev = process.env.NXRENT_PAYMENT_SECRETS_KEY_PREVIOUS;

  function restoreEnv() {
    if (prevKey === undefined) delete process.env.NXRENT_PAYMENT_SECRETS_KEY;
    else process.env.NXRENT_PAYMENT_SECRETS_KEY = prevKey;
    if (prevPrev === undefined) delete process.env.NXRENT_PAYMENT_SECRETS_KEY_PREVIOUS;
    else process.env.NXRENT_PAYMENT_SECRETS_KEY_PREVIOUS = prevPrev;
  }

  it("rejects unknown ciphertext version prefixes", () => {
    const key = randomBytes(32).toString("hex");
    process.env.NXRENT_PAYMENT_SECRETS_KEY = key;
    try {
      assert.equal(decryptPaymentSecret("nxenc:v99:not-real"), null);
      assert.equal(looksEncryptedPaymentSecret(`${PAYMENT_SECRET_PREFIX}abc`), true);
    } finally {
      restoreEnv();
    }
  });

  it("does not double-encrypt already sealed values", () => {
    const key = randomBytes(32).toString("hex");
    process.env.NXRENT_PAYMENT_SECRETS_KEY = key;
    try {
      const once = encryptPaymentSecret("sk_test_once")!;
      const twice = encryptPaymentSecret(once);
      assert.equal(twice, once);
      const sealed = sealOwnerPaymentSecretsForWrite({ stripeSecretKey: once });
      assert.equal(sealed.stripeSecretKey, once);
      assert.equal(unsealOwnerPaymentSecrets(sealed).stripeSecretKey, "sk_test_once");
    } finally {
      restoreEnv();
    }
  });

  it("rotates with PREVIOUS then re-seals under current", () => {
    const oldKey = randomBytes(32).toString("hex");
    const newKey = randomBytes(32).toString("hex");
    process.env.NXRENT_PAYMENT_SECRETS_KEY = oldKey;
    const cipher = encryptPaymentSecret("whsec_platform")!;
    process.env.NXRENT_PAYMENT_SECRETS_KEY = newKey;
    process.env.NXRENT_PAYMENT_SECRETS_KEY_PREVIOUS = oldKey;
    try {
      assert.equal(decryptPaymentSecret(cipher), "whsec_platform");
      const resealed = encryptPaymentSecret(decryptPaymentSecret(cipher));
      assert.ok(resealed && looksEncryptedPaymentSecret(resealed));
      delete process.env.NXRENT_PAYMENT_SECRETS_KEY_PREVIOUS;
      assert.equal(decryptPaymentSecret(resealed), "whsec_platform");
    } finally {
      restoreEnv();
    }
  });

  it("seals and dual-reads platform SystemConfig secrets", () => {
    assert.equal(isPlatformPaymentSecretConfigKey("platform.stripe.secret_key"), true);
    assert.equal(isPlatformPaymentSecretConfigKey("platform.stripe.publishable_key"), false);
    const key = randomBytes(32).toString("base64");
    process.env.NXRENT_PAYMENT_SECRETS_KEY = key;
    try {
      const sealed = sealPlatformConfigSecret("sk_live_platform");
      assert.equal(looksEncryptedPaymentSecret(sealed), true);
      assert.equal(unsealPlatformConfigSecret(sealed), "sk_live_platform");
      assert.equal(unsealPlatformConfigSecret("sk_live_plain"), "sk_live_plain");
    } finally {
      restoreEnv();
    }
  });
});
