import assert from "node:assert/strict";
import test from "node:test";
import { buildBillingOverviewSnapshot } from "./billing-overview";

const now = new Date("2026-10-27T12:00:00.000Z");

test("uses remaining balances for partial payments and separates failed attempts", () => {
  const snapshot = buildBillingOverviewSnapshot({
    now,
    gracePeriodDays: 5,
    tenants: [{ status: "ACTIVE", monthlyRent: 500, billingCadence: "MONTHLY", autoPayEnabled: true }],
    invoices: [
      {
        amount: 500,
        status: "PENDING",
        createdAt: "2026-10-01T12:00:00.000Z",
        dueDate: "2026-10-10T12:00:00.000Z",
        payments: [
          { amount: 125, recordStatus: "CONFIRMED", createdAt: "2026-10-05T12:00:00.000Z" },
          { amount: 375, recordStatus: "FAILED", createdAt: "2026-10-06T12:00:00.000Z" },
        ],
      },
    ],
  });

  assert.equal(snapshot.outstandingBalance, 375);
  assert.equal(snapshot.overdueBalance, 375);
  assert.equal(snapshot.collectedThisMonth, 125);
  assert.equal(snapshot.failedPaymentCount, 1);
  assert.equal(snapshot.collectionRate, 25);
});

test("calculates recurring rent, credits, deposits, upcoming dues, and autopay from active renters", () => {
  const snapshot = buildBillingOverviewSnapshot({
    now,
    gracePeriodDays: 5,
    tenants: [
      {
        status: "ACTIVE",
        monthlyRent: 100,
        billingCadence: "WEEKLY",
        accountCreditBalance: 20.1,
        securityDepositAmount: 250,
        autoPayEnabled: true,
      },
      { status: "INACTIVE", monthlyRent: 900, billingCadence: "MONTHLY", autoPayEnabled: true },
    ],
    invoices: [
      {
        amount: 200.1,
        status: "PENDING",
        createdAt: "2026-09-20T12:00:00.000Z",
        dueDate: "2026-11-01T12:00:00.000Z",
        payments: [],
      },
    ],
  });

  assert.equal(snapshot.monthlyRecurringRevenue, 433.33);
  assert.equal(snapshot.availableCredits, 20.1);
  assert.equal(snapshot.securityDepositsHeld, 250);
  assert.equal(snapshot.upcomingDueAmount, 200.1);
  assert.equal(snapshot.upcomingDueCount, 1);
  assert.equal(snapshot.autopayRate, 100);
});

test("does not count void invoices or canceled payment recordings", () => {
  const snapshot = buildBillingOverviewSnapshot({
    now,
    gracePeriodDays: 0,
    tenants: [],
    invoices: [
      {
        amount: 100,
        status: "VOID",
        createdAt: "2026-10-01T12:00:00.000Z",
        dueDate: "2026-10-02T12:00:00.000Z",
        payments: [{ amount: 100, recordStatus: "CONFIRMED", createdAt: "2026-10-02T12:00:00.000Z" }],
      },
      {
        amount: 80,
        status: "PENDING",
        createdAt: "2026-10-03T12:00:00.000Z",
        dueDate: "2026-11-20T12:00:00.000Z",
        payments: [{ amount: 80, recordStatus: "CANCELED", createdAt: "2026-10-04T12:00:00.000Z" }],
      },
    ],
  });

  assert.equal(snapshot.invoicedThisMonth, 80);
  assert.equal(snapshot.collectedThisMonth, 0);
  assert.equal(snapshot.outstandingBalance, 80);
});
