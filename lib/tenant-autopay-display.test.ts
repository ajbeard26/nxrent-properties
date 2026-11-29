import assert from "node:assert/strict";
import test from "node:test";
import { resolveTenantAutopayDisplay } from "./tenant-autopay-display";

test("keeps manual payment and saved-method state separate", () => {
  const display = resolveTenantAutopayDisplay({
    autoPayEnabled: false,
    paymentMethod: "CARD",
    paymentProvider: "STRIPE",
    paymentLast4: "4242",
  });

  assert.equal(display.enabled, false);
  assert.equal(display.title, "Autopay not enrolled");
  assert.equal(display.hasSavedMethod, true);
  assert.equal(display.savedMethodLabel, "Card ending 4242");
  assert.match(display.detail, /not charged automatically/i);
});

test("shows enrollment pending when no eligible method is saved", () => {
  const display = resolveTenantAutopayDisplay({
    autoPayEnabled: true,
    paymentMethod: "MANUAL",
  });

  assert.equal(display.methodKind, "pending");
  assert.equal(display.hasSavedMethod, false);
  assert.match(display.collectionNote, /can run until/i);
});

test("describes enrolled provider methods without claiming collection succeeded", () => {
  const display = resolveTenantAutopayDisplay({
    autoPayEnabled: true,
    paymentMethod: "SQUARE",
    paymentProvider: "SQUARE",
    paymentLast4: "1111",
  });

  assert.equal(display.methodKind, "square");
  assert.equal(display.savedMethodLabel, "Square card ending 1111");
  assert.match(display.collectionNote, /provider confirmation/i);
  assert.doesNotMatch(display.collectionNote, /paid/i);
});

test("supports schedule rows that expose a saved method without the method subtype", () => {
  const display = resolveTenantAutopayDisplay({
    autoPayEnabled: true,
    hasSavedPaymentMethod: true,
    paymentProvider: "STRIPE",
    paymentLast4: "6789",
  });

  assert.equal(display.enabled, true);
  assert.equal(display.hasSavedMethod, true);
  assert.notEqual(display.methodKind, "pending");
});
