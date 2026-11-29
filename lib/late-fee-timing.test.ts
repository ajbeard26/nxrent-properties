import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  expectedLateFeeChargeCount,
  isLateFeeEligibleNow,
  lateFeeClockStart,
} from "./late-fee-timing";
import {
  invoiceFollowsAutoLateFee,
  lateFeeAlreadyWaived,
  lateFeeMarkerForInvoice,
  parseLateFeeParentInvoiceId,
} from "./late-fee-invoice";

describe("lateFeeClockStart", () => {
  test("uses the issue date when an invoice is created after its due date", () => {
    const due = new Date("2026-10-11T16:00:00.000Z");
    const issued = new Date("2026-10-30T16:00:00.000Z");
    assert.equal(lateFeeClockStart(due, issued).toISOString(), issued.toISOString());
  });

  test("keeps the due date when the invoice was issued on time", () => {
    const due = new Date("2026-10-31T16:00:00.000Z");
    const issued = new Date("2026-10-24T16:00:00.000Z");
    assert.equal(lateFeeClockStart(due, issued).toISOString(), due.toISOString());
  });
});

describe("backdated invoices are not instantly late", () => {
  test("same-day recovered invoice is not eligible for a late fee", () => {
    const due = new Date("2026-10-11T16:00:00.000Z");
    const issued = new Date("2026-10-30T16:00:00.000Z");
    const now = new Date("2026-10-30T18:00:00.000Z");
    const clock = lateFeeClockStart(due, issued);
    assert.equal(isLateFeeEligibleNow(clock, 5, now, "America/New_York"), false);
    assert.equal(expectedLateFeeChargeCount(now, clock, 5, "ONE_TIME", "America/New_York"), 0);
  });
});

describe("late fee opt-out and waive", () => {
  test("tenant opt-out wins even if the invoice still says follow", () => {
    assert.equal(invoiceFollowsAutoLateFee(true, false), false);
    assert.equal(invoiceFollowsAutoLateFee(null, false), false);
    assert.equal(invoiceFollowsAutoLateFee(false, true), false);
    assert.equal(invoiceFollowsAutoLateFee(true, true), true);
  });

  test("parses the parent invoice from a late-fee note", () => {
    const id = "cmi123parent";
    assert.equal(parseLateFeeParentInvoiceId(lateFeeMarkerForInvoice(id)), id);
    assert.equal(parseLateFeeParentInvoiceId("Rent for October"), null);
  });

  test("voided late fees stay waived", () => {
    assert.equal(lateFeeAlreadyWaived([{ status: "VOID" }]), true);
    assert.equal(lateFeeAlreadyWaived([{ status: "PENDING" }]), false);
  });
});
