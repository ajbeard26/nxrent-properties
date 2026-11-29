import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { balanceFromLedgerEntries } from "@/lib/properties-ledger-math";

describe("balanceFromLedgerEntries", () => {
  it("charges increase balance and payments decrease it", () => {
    const balance = balanceFromLedgerEntries([
      { type: "CHARGE", amountCents: 150_000 },
      { type: "PAYMENT", amountCents: -100_000 },
      { type: "ADJUSTMENT", amountCents: -5_000 },
    ]);
    assert.equal(balance, 45_000);
  });

  it("treats payment amount as absolute reduction", () => {
    const balance = balanceFromLedgerEntries([
      { type: "CHARGE", amountCents: 50_000 },
      { type: "PAYMENT", amountCents: 50_000 },
    ]);
    assert.equal(balance, 0);
  });
});
