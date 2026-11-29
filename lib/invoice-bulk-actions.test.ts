import assert from "node:assert/strict";
import test from "node:test";
import { invoiceBulkIneligibilityReason } from "./invoice-bulk-actions";

const open = { status: "PENDING", archivedAt: null, confirmedPaymentTotal: 0 };

test("bulk cancel accepts unpaid invoices and rejects paid or partially paid invoices", () => {
  assert.equal(invoiceBulkIneligibilityReason("cancel", open), null);
  assert.match(invoiceBulkIneligibilityReason("cancel", { ...open, status: "PAID" }) ?? "", /cannot be canceled/i);
  assert.match(invoiceBulkIneligibilityReason("cancel", { ...open, confirmedPaymentTotal: 10 }) ?? "", /confirmed payments/i);
});

test("bulk payment rejects paid, canceled, and archived invoices", () => {
  assert.equal(invoiceBulkIneligibilityReason("mark_paid", open), null);
  assert.match(invoiceBulkIneligibilityReason("mark_paid", { ...open, status: "PAID" }) ?? "", /already paid/i);
  assert.match(invoiceBulkIneligibilityReason("mark_paid", { ...open, status: "VOID" }) ?? "", /canceled/i);
  assert.match(invoiceBulkIneligibilityReason("mark_paid", { ...open, archivedAt: new Date() }) ?? "", /restore/i);
});

test("archive and restore are inverse soft-state operations", () => {
  assert.equal(invoiceBulkIneligibilityReason("archive", open), null);
  assert.match(invoiceBulkIneligibilityReason("restore", open) ?? "", /not archived/i);
  const archived = { ...open, archivedAt: "2026-10-30T12:00:00.000Z" };
  assert.match(invoiceBulkIneligibilityReason("archive", archived) ?? "", /already archived/i);
  assert.equal(invoiceBulkIneligibilityReason("restore", archived), null);
});
