import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  billingScheduleOccurrenceForDate,
  billingScheduleOccurrencesReadyForDate,
  calculateBillingSchedulePreview,
  defaultAdvancedBillingSchedule,
  parseAdvancedBillingSchedule,
} from "./advanced-billing-schedule";

describe("advanced billing schedule", () => {
  it("builds semimonthly invoices on the configured dates", () => {
    const config = parseAdvancedBillingSchedule({
      ...defaultAdvancedBillingSchedule(),
      cadence: "SEMIMONTHLY",
      invoiceDay: 1,
      secondInvoiceDay: 15,
      dueDays: 5,
    });
    const rows = calculateBillingSchedulePreview({
      config,
      baseAmount: 500,
      from: new Date("2026-10-02T12:00:00Z"),
      count: 3,
    });
    assert.deepEqual(rows.map((row) => row.serviceDate.toISOString().slice(0, 10)), [
      "2026-10-15",
      "2026-11-01",
      "2026-11-15",
    ]);
    assert.equal(rows[0].dueDate.toISOString().slice(0, 10), "2026-10-20");
  });

  it("keeps biweekly schedules anchored across month boundaries", () => {
    const config = parseAdvancedBillingSchedule({
      ...defaultAdvancedBillingSchedule(),
      cadence: "BIWEEKLY",
      startDate: "2026-10-05",
      weekday: 1,
    });
    const rows = calculateBillingSchedulePreview({
      config,
      baseAmount: 250,
      from: new Date("2026-10-01T12:00:00Z"),
      count: 4,
    });
    assert.deepEqual(rows.map((row) => row.serviceDate.toISOString().slice(0, 10)), [
      "2026-10-05",
      "2026-10-19",
      "2026-11-02",
      "2026-11-16",
    ]);
  });

  it("applies recurring charges and discounts without negative totals", () => {
    const config = parseAdvancedBillingSchedule({
      ...defaultAdvancedBillingSchedule(),
      cadence: "MONTHLY",
      discountType: "PERCENT",
      discountValue: 10,
      recurringCharges: [{ id: "storage", label: "Storage", amount: 50 }],
    });
    const [row] = calculateBillingSchedulePreview({ config, baseAmount: 500, count: 1 });
    assert.equal(row.subtotal, 550);
    assert.equal(row.discount, 55);
    assert.equal(row.total, 495);
  });

  it("honors pauses and end dates", () => {
    const config = parseAdvancedBillingSchedule({
      ...defaultAdvancedBillingSchedule(),
      cadence: "WEEKLY",
      startDate: "2026-10-05",
      weekday: 1,
      pausedFrom: "2026-10-12",
      pausedUntil: "2026-10-19",
      endDate: "2026-11-02",
    });
    const rows = calculateBillingSchedulePreview({
      config,
      baseAmount: 100,
      from: new Date("2026-10-05T12:00:00Z"),
      count: 8,
    });
    assert.deepEqual(rows.map((row) => row.serviceDate.toISOString().slice(0, 10)), [
      "2026-10-05",
      "2026-10-26",
      "2026-11-02",
    ]);
  });

  it("recognizes an invoice lead-day occurrence", () => {
    const config = parseAdvancedBillingSchedule({
      ...defaultAdvancedBillingSchedule(),
      cadence: "MONTHLY",
      invoiceDay: 1,
      invoiceLeadDays: 5,
    });
    const occurrence = billingScheduleOccurrenceForDate(config, new Date("2026-10-27T09:00:00Z"));
    assert.equal(occurrence?.serviceDate.toISOString().slice(0, 10), "2026-11-01");
  });

  it("keeps weekly due dates on the invoice weekday when generated early", () => {
    const config = parseAdvancedBillingSchedule({
      ...defaultAdvancedBillingSchedule(),
      cadence: "WEEKLY",
      startDate: "2026-10-02",
      weekday: 6, // Saturday
      invoiceLeadDays: 6,
      dueDays: 0,
      autoInvoice: true,
    });
    const rows = billingScheduleOccurrencesReadyForDate(config, new Date("2026-11-01T18:00:00Z"));
    const createdToday = rows.find((row) => row.invoiceDate.toISOString().slice(0, 10) === "2026-11-01");
    assert.equal(createdToday?.serviceDate.toISOString().slice(0, 10), "2026-11-07");
    assert.equal(createdToday?.dueDate.toISOString().slice(0, 10), "2026-11-07");
  });

  it("applies monthly net terms from the invoice day, not the early create date", () => {
    const config = parseAdvancedBillingSchedule({
      ...defaultAdvancedBillingSchedule(),
      cadence: "MONTHLY",
      invoiceDay: 1,
      invoiceLeadDays: 6,
      dueDays: 0,
    });
    const [row] = calculateBillingSchedulePreview({
      config,
      baseAmount: 500,
      from: new Date("2026-11-02T12:00:00Z"),
      count: 1,
    });
    assert.equal(row.serviceDate.toISOString().slice(0, 10), "2026-12-01");
    assert.equal(row.invoiceDate.toISOString().slice(0, 10), "2026-11-25");
    assert.equal(row.dueDate.toISOString().slice(0, 10), "2026-12-01");
  });

  it("recovers a monthly invoice when the billing cron missed the exact lead day", () => {
    const config = parseAdvancedBillingSchedule({
      ...defaultAdvancedBillingSchedule(),
      cadence: "MONTHLY",
      invoiceDay: 15,
      invoiceLeadDays: 6,
      autoInvoice: true,
    });
    const rows = billingScheduleOccurrencesReadyForDate(config, new Date("2026-11-11T18:00:00Z"));
    assert.deepEqual(rows.map((row) => ({
      service: row.serviceDate.toISOString().slice(0, 10),
      generate: row.invoiceDate.toISOString().slice(0, 10),
    })), [{ service: "2026-11-15", generate: "2026-11-09" }]);
  });

  it("does not recover invoices outside the bounded missed-run window", () => {
    const config = parseAdvancedBillingSchedule({
      ...defaultAdvancedBillingSchedule(),
      cadence: "MONTHLY",
      invoiceDay: 1,
      invoiceLeadDays: 6,
      autoInvoice: true,
    });
    const rows = billingScheduleOccurrencesReadyForDate(config, new Date("2026-11-20T12:00:00Z"), 7);
    assert.equal(rows.length, 0);
  });

  it("previews a daily prorated first month", () => {
    const config = parseAdvancedBillingSchedule({
      ...defaultAdvancedBillingSchedule(),
      cadence: "MONTHLY",
      startDate: "2026-10-16",
      invoiceDay: 1,
      prorationMode: "DAILY",
    });
    const [row] = calculateBillingSchedulePreview({
      config,
      baseAmount: 620,
      from: new Date("2026-10-01T12:00:00Z"),
      count: 1,
    });
    assert.equal(row.prorated, true);
    assert.equal(row.total, 320);
  });

  it("clamps month-end invoices onto the last day of shorter months", () => {
    const config = parseAdvancedBillingSchedule({
      ...defaultAdvancedBillingSchedule(),
      cadence: "MONTHLY",
      invoiceDay: 31,
      dueDays: 0,
    });
    const rows = calculateBillingSchedulePreview({
      config,
      baseAmount: 400,
      from: new Date("2026-01-01T12:00:00Z"),
      count: 3,
    });
    assert.deepEqual(rows.map((row) => row.serviceDate.toISOString().slice(0, 10)), [
      "2026-01-31",
      "2026-02-28",
      "2026-03-31",
    ]);
  });

  it("keeps leap-year February on the 29th when invoicing the 31st", () => {
    const config = parseAdvancedBillingSchedule({
      ...defaultAdvancedBillingSchedule(),
      cadence: "MONTHLY",
      invoiceDay: 31,
    });
    const rows = calculateBillingSchedulePreview({
      config,
      baseAmount: 400,
      from: new Date("2028-02-01T12:00:00Z"),
      count: 1,
    });
    assert.equal(rows[0].serviceDate.toISOString().slice(0, 10), "2028-02-29");
  });

  it("skips a pause window without dropping later occurrences", () => {
    const config = parseAdvancedBillingSchedule({
      ...defaultAdvancedBillingSchedule(),
      cadence: "MONTHLY",
      invoiceDay: 1,
      pausedFrom: "2026-03-01",
      pausedUntil: "2026-03-31",
    });
    const rows = calculateBillingSchedulePreview({
      config,
      baseAmount: 500,
      from: new Date("2026-02-01T12:00:00Z"),
      count: 3,
    });
    assert.deepEqual(rows.map((row) => row.serviceDate.toISOString().slice(0, 10)), [
      "2026-02-01",
      "2026-04-01",
      "2026-05-01",
    ]);
  });

  it("applies a flat discount after recurring charges", () => {
    const config = parseAdvancedBillingSchedule({
      ...defaultAdvancedBillingSchedule(),
      cadence: "MONTHLY",
      discountType: "FLAT",
      discountValue: 75,
      recurringCharges: [{ id: "wifi", label: "Wifi", amount: 25 }],
    });
    const [row] = calculateBillingSchedulePreview({ config, baseAmount: 200, count: 1 });
    assert.equal(row.subtotal, 225);
    assert.equal(row.discount, 75);
    assert.equal(row.total, 150);
  });
});
