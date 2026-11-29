import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import {
  decryptAmbassadorSecret,
  encryptAmbassadorSecret,
  last4Digits,
  maskAccountNumber,
  maskRoutingNumber,
} from "@/lib/ambassador/crypto";

describe("ambassador ACH/tax crypto + masking", () => {
  const prevKey = process.env.NXRENT_PAYMENT_SECRETS_KEY;
  const prevPrev = process.env.NXRENT_PAYMENT_SECRETS_KEY_PREVIOUS;
  const testKey = Buffer.alloc(32, 7).toString("hex");

  before(() => {
    process.env.NXRENT_PAYMENT_SECRETS_KEY = testKey;
    delete process.env.NXRENT_PAYMENT_SECRETS_KEY_PREVIOUS;
  });

  after(() => {
    if (prevKey === undefined) delete process.env.NXRENT_PAYMENT_SECRETS_KEY;
    else process.env.NXRENT_PAYMENT_SECRETS_KEY = prevKey;
    if (prevPrev === undefined) delete process.env.NXRENT_PAYMENT_SECRETS_KEY_PREVIOUS;
    else process.env.NXRENT_PAYMENT_SECRETS_KEY_PREVIOUS = prevPrev;
  });

  it("encrypts account numbers and decrypts round-trip", () => {
    const cipher = encryptAmbassadorSecret("123456789");
    assert.match(cipher, /^nxenc:v1:/);
    assert.notEqual(cipher, "123456789");
    assert.equal(decryptAmbassadorSecret(cipher), "123456789");
  });

  it("masks last4 for UI responses (never full account)", () => {
    assert.equal(last4Digits("123456789"), "6789");
    assert.equal(maskAccountNumber("6789"), "••••6789");
    assert.equal(maskRoutingNumber("0210"), "••••0210");
  });

  it("TIN last4 strips non-digits", () => {
    assert.equal(last4Digits("12-3456789"), "6789");
  });
});
