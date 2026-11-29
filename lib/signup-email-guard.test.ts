import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isDisposableEmail } from "disposable-email-domains-js";

describe("signup email disposable blocklist", () => {
  it("flags known disposable providers", () => {
    assert.equal(isDisposableEmail("user@mailinator.com"), true);
    assert.equal(isDisposableEmail("user@guerrillamail.com"), true);
  });

  it("allows common long-lived providers", () => {
    assert.equal(isDisposableEmail("owner@gmail.com"), false);
    assert.equal(isDisposableEmail("owner@outlook.com"), false);
  });
});
