import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isOwnerBrowserPathAllowed } from "@/lib/owner-closure-access";

describe("payment-hold browser paths", () => {
  it("lets owners open Overview while NXRENT plan billing is on hold", () => {
    assert.equal(isOwnerBrowserPathAllowed("/dashboard", "PAYMENT_REQUIRED"), true);
    assert.equal(isOwnerBrowserPathAllowed("/account-status", "PAYMENT_REQUIRED"), true);
    assert.equal(isOwnerBrowserPathAllowed("/tenants", "PAYMENT_REQUIRED"), false);
  });
});
